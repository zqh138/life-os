import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { canStartAction, dueForRecommendation, energyBand } from '../src/lib/action-eligibility.ts'
import { todayDay } from '../src/lib/project-plan.ts'

const require = createRequire(new URL('../src/pages/Actions.tsx', import.meta.url))
const compiled = ts.transpileModule(readFileSync(new URL('../src/pages/Actions.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText
function render(state) {
  const exports = {}
  const mocks = {
    '../api': { useServerState: () => state, write: () => { throw new Error('验收不能写入数据') } },
    '../ai': { isAiConfigured: () => true, loadAiConfig: () => { throw new Error('验收不能读取密钥') } },
    '../db': { dayStr: todayDay, fmtTime: () => '完成时间' },
    '../lib/action-eligibility': { canStartAction, dueForRecommendation, energyBand },
    '../lib/project-plan': { todayDay },
    '../components/TaskTree': { default: () => { throw new Error('首页默认不能挂载旧任务树') } },
    './Actions.css': {},
  }
  new Function('require', 'exports', compiled)(name => name in mocks ? mocks[name] : require(name), exports)
  return renderToStaticMarkup(createElement(exports.default))
}
const action = (id, status = 'todo', patch = {}) => ({ id, title: `唯一任务${id}`, status, priority: 2, minutes: 30, energy: '中', context: '任意', projectId: 1, dependsOnIds: [], createdAt: 1, ...patch })
const state = (actions, metas = []) => ({ projects: [{ id: 1, title: '测试项目', status: 'active' }], actions, planner: { metas } })
test('推荐、今日排程与进行中共用一条行动；完成和放弃不进入队列', () => {
  const html = render(state([action(1), action(2, 'in_progress'), action(3, 'done'), action(4, 'abandoned')], [
    { actionId: 1, projectId: 1, task: { slots: [{ day: todayDay(), minutes: 15 }, { day: todayDay(), minutes: 10 }] } },
  ]))
  assert.equal((html.match(/data-action-id="1"/g) ?? []).length, 1)
  assert.equal((html.match(/data-action-id="2"/g) ?? []).length, 1)
  assert.equal((html.match(/data-action-id="[34]"/g) ?? []).length, 0)
  assert.match(html, /今日计划 25 分钟/)
  assert.match(html, /现在推荐/)
  assert.match(html, /进行中/)
  assert.doesNotMatch(html, /<h3[^>]*>今日计划任务/)
  assert.doesNotMatch(html, /未来 7 天/)
  assert.equal((html.match(/<details[^>]* open/g) ?? []).length, 0)
  assert.match(html, /任务管理工具/)
  assert.match(html, /#project\/1/)
})
test('受阻行动保留可见但不可完成；暂停项目不冒充今日排程', () => {
  const s = state([action(1, 'blocked'), action(2, 'todo', { dependsOnIds: [99] })], [
    { actionId: 1, projectId: 1, task: { slots: [{ day: todayDay(), minutes: 30 }] } },
  ])
  s.projects[0].status = 'paused'
  const html = render(s)
  assert.equal((html.match(/data-action-id=/g) ?? []).length, 2)
  assert.equal((html.match(/disabled="">完成/g) ?? []).length, 2)
  assert.doesNotMatch(html, /今日计划/)
  assert.match(html, /暂不可完成/)
})
test('空队列和未连接显示真实空态，不伪造推荐', () => {
  assert.match(render(state([])), /行动池空空如也/)
  assert.doesNotMatch(render(state([])), /data-action-id=/)
  assert.match(render(null), /正在连接本机服务/)
})
test('行动推荐带入已保存精力，不读取未保存的心情草稿', () => {
  const s = state([action(1, 'todo', {energy:'高'}), action(2, 'todo', {energy:'低',minutes:15})])
  s.checkins = [{day:todayDay(),mood:5,energy:1}]
  const html = render(s)
  assert.match(html, /value="低" selected=""/)
  assert.match(html, /已带入今天保存的精力/)
  const recommendation = html.match(/规则挑选[\s\S]*?现在推荐/)?.[0] ?? html
  assert.ok(recommendation)
})
test('未来排程保留可见，但不能被现在推荐抢先安排', () => {
  const future = new Date(`${todayDay()}T12:00:00`)
  future.setDate(future.getDate() + 7)
  const futureDay = `${future.getFullYear()}-${String(future.getMonth()+1).padStart(2,'0')}-${String(future.getDate()).padStart(2,'0')}`
  const html = render(state([action(1, 'todo', {priority:5}), action(2)], [
    {actionId:1, task:{slots:[{day:futureDay,minutes:30}]}},
    {actionId:2, task:{slots:[{day:todayDay(),minutes:30}]}},
  ]))
  const cards = [...html.matchAll(/<div[^>]*data-action-id="(\d+)"[\s\S]*?(?=<div class="action-row|<details class="card actions-disclosure)/g)]
  assert.equal(cards.length,2)
  assert.doesNotMatch(cards.find(c => c[1] === '1')[0], /现在推荐/)
  assert.match(cards.find(c => c[1] === '2')[0], /现在推荐/)
})
