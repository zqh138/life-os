import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { dayStr } from '../src/db.ts'
import { canStartAction, energyBand } from '../src/lib/action-eligibility.ts'

function load(path, imports = {}) {
  const exports = {}
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  new Function('require', 'exports', code)(name => {
    if (!(name in imports)) throw new Error(`Unexpected dependency ${name}`)
    return imports[name]
  }, exports)
  return exports
}
const zodiac = load('../src/zodiac.ts')
const lib = load('../src/lib/mood-companion.ts', {'../db':{dayStr},'../zodiac':zodiac,'./action-eligibility':{canStartAction,energyBand}})
const now = new Date(2026,9,6,12).getTime(), day = dayStr(now), yesterday = now - 86400000
const base = () => ({
  checkins:[{day,mood:3,energy:2,note:'今日本人备注',createdAt:now},{day:dayStr(yesterday),mood:5,energy:5,note:'昨日不应发送'}],
  decisions:[{id:1,createdAt:now,question:'今日选择',conclusion:'做',reason:'今日理由',principleIds:[7],basis:{private:'不能发送'}},{id:2,createdAt:yesterday,question:'昨日决策'}],
  actions:[{id:1,title:'今日行动',today:true,createdAt:yesterday,status:'todo',minutes:15,energy:'低',priority:2,dependsOnIds:[]},{id:2,title:'昨日其他行动',today:false,createdAt:yesterday,status:'todo',minutes:20,energy:'高',priority:3,dependsOnIds:[]}],
  projects:[],principles:[{title:'不应发送原则库'}],mbtiSnapshots:[{type:'不应发送人格'}],messages:[{text:'不应发送历史对话'}],
})
const output = n => ({reply:'听到你的感受了。',mood:3,energy:2,summary:'有点疲惫，也有踏实感。',zodiac:{number:n,evaluation:'这只是本轮描述的暂时解读。',reason:'你描述了疲惫与踏实同时存在。',sources:['conversation']}})

test('数据范围严格限制为今日记录；不包含原则、人格、旧对话及无关旧任务', () => {
  const context = lib.companionContext(base(),day)
  assert.equal(context.decisions.length,1); assert.equal(context.actions.length,1)
  assert.deepEqual(context.checkin,{source:'checkin',mood:3,energy:2,note:'今日本人备注'})
  assert.doesNotMatch(JSON.stringify(context),/昨日|不应发送|private|principleIds|basis/)
})
test('相同心情与精力输入能够接受完整12种生肖；没有五档固定映射', () => {
  const context = lib.companionContext(base(),day)
  for (let n=1;n<=12;n++) assert.equal(lib.parseCompanionResult(output(n),context).zodiac.number,n)
  for(const z of zodiac.ZODIACS) assert.ok(lib.companionSystem().includes(z.personality))
})
test('拒绝非法分数、生肖、空回复、过长备注与不存在的证据来源', () => {
  const context = lib.companionContext(base(),day)
  for(const bad of [ {...output(1),mood:0},{...output(1),energy:'3'},output(13),{...output(1),reply:''},{...output(1),summary:'长'.repeat(101)},{...output(1),zodiac:{...output(1).zodiac,sources:['decision:2']}},null ]) {
    assert.throws(()=>lib.parseCompanionResult(bad,context))
  }
})
test('状态或行动内容更新会改变分析输入指纹', () => {
  const s=base(), before=JSON.stringify(lib.companionContext(s,day))
  s.checkins[0].energy=4
  assert.notEqual(JSON.stringify(lib.companionContext(s,day)),before)
  s.actions[0].status='done'
  assert.notEqual(JSON.stringify(lib.companionContext(s,day)),before)
})
test('轻成长依据唯一日期及真实完成行动，不奖励重复保存、不惩罚低落', () => {
  const s=base()
  s.checkins.push({...s.checkins[0],mood:1})
  assert.deepEqual(lib.companionGrowth(s),{days:2,completed:0,moments:2,stage:'初识'})
  s.actions[0].status='done'; s.actions.push({...s.actions[0]})
  assert.equal(lib.companionGrowth(s).completed,1)
})
test('行动匹配尊重精力、时间、依赖与暂停项目，且不修改源数据', () => {
  const s=base()
  s.actions.push({...s.actions[0],id:3,title:'受阻',dependsOnIds:[99],priority:3})
  s.actions.push({...s.actions[0],id:4,title:'暂停项目',projectId:1,priority:3})
  s.projects=[{id:1,status:'paused'}]
  const before=JSON.stringify(s)
  assert.equal(lib.companionAction(s,1).id,1)
  assert.equal(JSON.stringify(s),before)
  assert.deepEqual([1,2,3,4,5].map(energyBand),['低','低','中','高','高'])
})
