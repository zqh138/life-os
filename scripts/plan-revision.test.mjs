import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { todayDay, addDays } from '../src/lib/project-plan.ts'

test('AI修改计划：隔离数据库与模拟AI，不读用户密钥', { timeout: 15000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'life-os-revision-test-'))
  process.env.LIFE_OS_DB_PATH = join(dir, 'test.db')
  const dbm = await import('../server/db.ts'), planner = await import('../server/plans.ts')
  const originalFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = originalFetch; dbm.db.close(); rmSync(dir, { recursive: true, force: true }) })
  const id = dbm.insertProject({ title: '模拟项目', objective: '练习与复盘', dueAt: null })
  const lockedId = dbm.insertAction({ title: '已完成不可覆盖', minutes: 10, priority: 2, energy: '中', context: '任意', projectId: id })
  dbm.completeAction(lockedId)
  const profile = { goal: '完成练习', baseline: '模拟基础', startDay: todayDay(), deadline: addDays(todayDay(), 7), globalMinutes: 90, projectMinutes: 60, weekdays: [0, 1, 2, 3, 4, 5, 6] }
  const task = (key, patch = {}) => ({ key, title: key, stage: '训练', minutes: 25, weight: 50, why: '支持目标', steps: '完成练习', criterion: '记录正确率', dependencies: [], resources: [], status: 'todo', protected: false, source: 'ai', slots: [], ...patch })
  const saved = planner.manualDraft(id, profile)
  const locked = saved.tasks[0]
  const tasks = [locked, task('read', { steps: '用户尚未保存的步骤' }), task('listen')]
  const cfg = { baseURL: 'https://mock.invalid/v1', apiKey: 'fake-test-only', model: 'mock' }
  let output, received, called = 0, during = () => {}
  globalThis.fetch = async (_url, options) => {
    called++; received = JSON.parse(options.body); during()
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(output) } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  const payload = list => ({ tasks: list.map(x => ({ ...x, resourceIds: [] })) })
  const revise = (list = tasks, targetKey, instruction = '拆细阅读并保留听力') => planner.revisePlan(id, profile, list, saved.fingerprint, instruction, targetKey, cfg)
  const snapshot = () => JSON.stringify({ drafts: planner.plannerState().drafts, actions: dbm.allActions(), plans: planner.plannerState().plans })

  await t.test('读取当前未保存草稿；全计划预览不写草稿/行动/启用计划', async () => {
    const before = snapshot()
    output = payload([locked, task('read', { minutes: 20, steps: '分题型练习并复盘' }), task('listen')])
    const result = await revise()
    assert.equal(result.tasks.find(x => x.key === 'read').steps, '分题型练习并复盘')
    assert.equal(result.tasks.find(x => x.key === 'listen').minutes, 25)
    assert.equal(JSON.parse(received.messages[1].content).tasks.find(x => x.key === 'read').steps, '用户尚未保存的步骤')
    assert.equal(JSON.parse(received.messages[1].content).instruction, '拆细阅读并保留听力')
    assert.equal(snapshot(), before)
  })
  await t.test('只改一项任务，不触碰其他新任务', async () => {
    output = payload([task('read', { minutes: 15, steps: '只练一组阅读' })])
    const result = await revise(tasks, 'read')
    assert.equal(result.tasks.find(x => x.key === 'read').minutes, 15)
    assert.deepEqual(result.tasks.find(x => x.key === 'listen'), { ...tasks[2], slots: result.tasks.find(x => x.key === 'listen').slots })
    output = payload([task('read'), task('listen', { title: '越界修改' })])
    await assert.rejects(() => revise(tasks, 'read'), /超出所选/)
    await assert.rejects(() => revise(tasks, locked.key), /受保护/)
  })
  await t.test('恢复AI篡改或漏掉的受保护既有任务；允许拆分未启用任务', async () => {
    const before = snapshot()
    output = payload([{ ...locked, title: '恶意覆盖完成任务' }, task('read1'), task('read2', { dependencies: ['read1'] }), task('listen')])
    const result = await revise()
    assert.deepEqual(result.tasks.find(x => x.key === locked.key), locked)
    assert.ok(!result.tasks.some(x => x.key === 'read'))
    output = payload([task('read'), task('listen')])
    assert.deepEqual((await revise()).tasks.find(x => x.key === locked.key), locked)
    assert.equal(snapshot(), before)
  })
  await t.test('空输入、虚构资源、循环依赖和坏JSON均不改原草稿', async () => {
    const before = snapshot(), count = called
    await assert.rejects(() => revise(tasks, undefined, ' '), /修改要求/)
    assert.equal(called, count)
    output = { tasks: [{ ...task('read'), resourceIds: [9] }] }
    await assert.rejects(() => revise(), /不存在的资源/)
    output = payload([locked, task('read', { dependencies: ['listen'] }), task('listen', { dependencies: ['read'] })])
    await assert.rejects(() => revise(), /循环/)
    output = { tasks: 'bad' }
    await assert.rejects(() => revise(), /有效计划/)
    assert.equal(snapshot(), before)
  })
  await t.test('实际AI修改链路：修正周末重复锚点，补齐空白工作日，每周实例可逐日展示且不自动保存', async () => {
    const before = snapshot()
    const p = {...profile,goal:'四级备考',startDay:'2026-10-06',deadline:'2026-12-12',weekdays:[1,2,3,4,5],projectMinutes:90}
    output = payload([locked,task('words',{title:'词汇训练',minutes:15}),task('weekly',{title:'每周复盘与下周计划',minutes:15,timing:{startDay:'2026-10-10',endDay:p.deadline,everyDays:7}})])
    const result = await planner.revisePlan(id,p,[locked,task('words',{title:'词汇训练',minutes:15})],saved.fingerprint,'中间还有很多空的时间没安排，请补齐',undefined,cfg)
    assert.deepEqual(result.conflicts,[])
    assert.equal(result.tasks.filter(t=>t.series?.key==='weekly').length,9)
    assert.match(result.warnings.join(''),/2026-10-10.*2026-10-12/)
    for(let day='2026-11-30';day<='2026-12-04';day=addDays(day,1)) assert.ok(result.tasks.some(t=>t.slots.some(s=>s.day===day)), `时间表漏排${day}`)
    assert.equal(snapshot(),before)
    assert.ok(received.messages[0].content.includes('timing'))
  })
  await t.test('AI响应中已有行动变化，拒绝过期修改', async () => {
    const unchangedDrafts = JSON.stringify(planner.plannerState().drafts)
    output = payload([locked, task('read'), task('listen')])
    during = () => dbm.updateActionPlan({ ...dbm.allActions().find(a => a.id === lockedId), notes: '并发更新' })
    await assert.rejects(() => revise(), /来源已变化/)
    during = () => {}
    assert.equal(JSON.stringify(planner.plannerState().drafts), unchangedDrafts)
  })
  await t.test('其他操作已保存新草稿，旧建议不能覆盖它', async () => {
    const old = planner.manualDraft(id, profile)
    const newest = planner.manualDraft(id, profile)
    await assert.rejects(() => planner.planOperation('preview', { projectId: id, profile, tasks: [...old.tasks, task('new')], fingerprint: old.fingerprint, draftToken: old.token }), /不会覆盖新草稿/)
    assert.equal(planner.plannerState().drafts[0].token, newest.token)
  })
  await t.test('采用只保存草稿；再次确认启用才写行动，任务依赖共用数据', async () => {
    const base = planner.manualDraft(id, profile), current = [...base.tasks, task('r1'), task('r2', { dependencies: ['r1'] })]
    output = payload([...base.tasks, task('r1', { steps: '修改后的第一步' }), task('r2', { dependencies: ['r1'] })])
    const preview = await planner.planOperation('revise', { projectId: id, profile, tasks: current, fingerprint: base.fingerprint, instruction: '具体化第一步', ai: cfg })
    const count = dbm.allActions().length
    const adopted = planner.previewPlan(id, profile, preview.tasks, preview.fingerprint)
    assert.equal(dbm.allActions().length, count)
    assert.equal(planner.plannerState().plans.length, 0)
    assert.throws(() => planner.activatePlan(id, adopted.token, false), /确认/)
    planner.activatePlan(id, adopted.token, true)
    const actions = dbm.allActions(), first = actions.find(a => a.title === 'r1'), second = actions.find(a => a.title === 'r2')
    assert.equal(actions.length, count + 2)
    assert.equal(first.notes, '修改后的第一步')
    assert.deepEqual(second.dependsOnIds, [first.id])
    assert.equal(actions.find(a => a.id === lockedId).status, 'done')
  })
})
