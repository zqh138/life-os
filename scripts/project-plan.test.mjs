import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { addDays, schedulePlan, weekDays, validDay, todayDay, safeResourceUrl } from '../src/lib/project-plan.ts'

const profile = { goal:'完成学习练习', baseline:'需要基线测评',startDay:'2026-10-05',deadline:'2026-10-09',globalMinutes:60,projectMinutes:40,weekdays:[1,2,3,4,5] }
const task = (key, minutes=25, dependencies=[]) => ({key,title:key,stage:'练习',minutes,weight:50,why:'支撑目标',steps:'完成练习',criterion:'记录完成结果',dependencies,resources:[],status:'todo',protected:false,source:'ai',slots:[]})
test('日期、长任务分日、同日依赖顺序与预算',()=>{
  assert.equal(validDay('2026-02-30'),false)
  assert.deepEqual(weekDays('2026-10-05'),['2026-10-05','2026-10-06','2026-10-07','2026-10-08','2026-10-09','2026-10-10','2026-10-11'])
  assert.equal(todayDay(Date.parse('2026-10-04T18:00:00Z')),'2026-10-05')
  const result=schedulePlan(profile,[task('a',15),task('b',50,['a'])])
  assert.deepEqual(result.conflicts,[])
  assert.deepEqual(result.tasks[1].slots,[{day:'2026-10-05',startMinute:15,minutes:25},{day:'2026-10-06',startMinute:0,minutes:25}])
})
test('多项目预留、超载、循环与无效依赖阻止启用',()=>{
  const result=schedulePlan({...profile,deadline:profile.startDay},[task('a',30)],[{day:profile.startDay,startMinute:0,minutes:40}])
  assert.match(result.conflicts.join(''),/10分钟/)
  assert.throws(()=>schedulePlan(profile,[task('a',10,['b']),task('b',10,['a'])]),/循环/)
  assert.throws(()=>schedulePlan(profile,[task('a',10,['no'])]),/不存在/)
  assert.throws(()=>schedulePlan({...profile,projectMinutes:90},[task('a')]),/预算/)
  assert.throws(()=>safeResourceUrl('javascript:alert(1)'),/HTTPS/)
  assert.throws(()=>safeResourceUrl('https://localhost/x'),/公共/)
  assert.throws(()=>safeResourceUrl('https://user:pass@example.com/x'),/凭据/)
})
test('保护任务日期及依赖冲突，不静默移动',()=>{
  const locked={...task('locked',20,['pre']),protected:true,slots:[{day:'2026-10-05',startMinute:0,minutes:20}]}
  const result=schedulePlan(profile,[task('pre',25),locked])
  assert.deepEqual(result.tasks[1].slots,locked.slots)
  assert.match(result.conflicts.join(''),/早于前置/)
})
test('保留存在间隙的排程，新任务不与受保护/其他项目分钟区间重叠',()=>{
  const reserved=[{day:profile.startDay,startMinute:10,minutes:10}]
  const result=schedulePlan({...profile,projectMinutes:60},[task('new',35)],reserved)
  assert.deepEqual(result.tasks[0].slots,[{day:profile.startDay,startMinute:0,minutes:10},{day:profile.startDay,startMinute:20,minutes:25}])
  const locked={...task('locked',20),protected:true,slots:[{day:profile.startDay,startMinute:5,minutes:20}]}
  assert.match(schedulePlan(profile,[locked],reserved).conflicts.join(''),/重叠/)
})
test('当天已完成的实际投入同时消耗全局和本项目预算',()=>{
  const actual=[{day:profile.startDay,startMinute:0,minutes:20}]
  const result=schedulePlan({...profile,globalMinutes:120},[task('remaining',40)],actual,actual)
  assert.deepEqual(result.conflicts,[])
  assert.deepEqual(result.tasks[0].slots,[{day:profile.startDay,startMinute:20,minutes:20},{day:'2026-10-06',startMinute:0,minutes:20}])
})
test('真实SQLite：草稿、确认、幂等启用、保护、全局冲突、结果与持久化', {timeout:15000}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),'life-os-plan-test-'))
  process.env.LIFE_OS_DB_PATH=join(dir,'test.db')
  const dbm=await import('../server/db.ts'), planner=await import('../server/plans.ts')
  t.after(()=>{dbm.db.close();rmSync(dir,{recursive:true,force:true})})
  const pid=dbm.insertProject({title:'四级隔离验收',objective:'学习',dueAt:null})
  const original=dbm.insertAction({title:'现有完成任务',priority:2,minutes:10,energy:'中',context:'任意',projectId:pid})
  dbm.completeAction(original)
  let draft=planner.manualDraft(pid,profile)
  const count=dbm.allActions().length
  draft=planner.previewPlan(pid,profile,[...draft.tasks,task('first',25),task('second',25,['first'])],draft.fingerprint)
  assert.equal(dbm.allActions().length,count)
  assert.throws(()=>planner.activatePlan(pid,draft.token,false),/确认/)
  planner.activatePlan(pid,draft.token,true)
  assert.equal(dbm.allActions().length,count+2)
  assert.throws(()=>planner.activatePlan(pid,draft.token,true),/草稿/)
  const actions=dbm.allActions().filter(a=>a.projectId===pid),first=actions.find(a=>a.title==='first'),second=actions.find(a=>a.title==='second')
  assert.deepEqual(second.dependsOnIds,[first.id])
  assert.equal(actions.find(a=>a.id===original).status,'done')
  assert.throws(()=>planner.recordPlanResult(second.id,25,'尝试完成',true),/前置/)
  assert.equal(planner.plannerState().metas.find(m=>m.actionId===second.id).feedback,undefined)
  await assert.rejects(()=>planner.planOperation('start',{actionId:second.id}),/前置/)
  await planner.planOperation('start',{actionId:first.id})
  assert.equal(dbm.allActions().find(a=>a.id===first.id).status,'in_progress')
  planner.recordPlanResult(first.id,30,'完成复述',true,80)
  assert.equal(dbm.allActions().find(a=>a.id===first.id).status,'done')
  assert.equal(planner.plannerState().metas.find(m=>m.actionId===first.id).feedback.minutes,30)
  const replanProfile={...profile,startDay:'2026-10-06'}
  draft=planner.manualDraft(pid,replanProfile)
  const edited=draft.tasks.map(x=>x.existingId===first.id?{...x,title:'AI覆盖'}:x)
  assert.throws(()=>planner.previewPlan(pid,replanProfile,edited,draft.fingerprint),/必须保留/)
  dbm.updateActionPlan({...second,title:'用户手改',projectId:pid})
  assert.throws(()=>planner.previewPlan(pid,replanProfile,draft.tasks,draft.fingerprint),/来源已变化/)
  assert.equal(planner.existingPlanTasks(pid).find(x=>x.existingId===second.id).protected,true)
  const pid2=dbm.insertProject({title:'另一项目',objective:'工作',dueAt:null})
  const oneDay={...profile,deadline:profile.startDay,projectMinutes:60}
  let d2=planner.manualDraft(pid2,oneDay)
  d2=planner.previewPlan(pid2,oneDay,[task('work',60)],d2.fingerprint)
  assert.ok(d2.conflicts.length>0)
  assert.throws(()=>planner.activatePlan(pid2,d2.token,true),/排不进|超过/)
  assert.equal(dbm.allActions().filter(a=>a.projectId===pid2).length,0)
  assert.equal(planner.plannerState().plans.length,1)
  assert.equal(planner.plannerState().history.length,1)
  const today=todayDay(), pid3=dbm.insertProject({title:'当天实际投入验收',objective:'工作',dueAt:null})
  const dailyProfile={...profile,startDay:today,deadline:addDays(today,6),globalMinutes:720,projectMinutes:40,weekdays:[0,1,2,3,4,5,6]}
  let d3=planner.manualDraft(pid3,dailyProfile)
  d3=planner.previewPlan(pid3,dailyProfile,[task('completedActual',20)],d3.fingerprint)
  planner.activatePlan(pid3,d3.token,true)
  const completedActual=dbm.allActions().find(a=>a.projectId===pid3)
  planner.recordPlanResult(completedActual.id,20,'今天已投入20分钟',true)
  d3=planner.manualDraft(pid3,dailyProfile)
  d3=planner.previewPlan(pid3,dailyProfile,[...d3.tasks,task('remainingActual',40)],d3.fingerprint)
  assert.deepEqual(d3.conflicts,[])
  assert.equal(d3.tasks.find(x=>x.key==='remainingActual').slots.filter(s=>s.day===today).reduce((n,s)=>n+s.minutes,0),20)
  const resource=await planner.verifyResource('https://192.168.1.1/test','内网')
  assert.equal(resource.status,'unavailable')
  assert.match(resource.access,/内网/)
})
