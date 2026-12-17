import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { canStartAction } from '../src/lib/action-eligibility.ts'
import { mbtiSourceFingerprint } from '../src/lib/mbti-evidence.ts'

test('真实写入入口：原则权限、冻结依据、复盘分离、MBTI实验原子落库', {timeout:10000}, async (t)=>{
  const root = mkdtempSync(join(tmpdir(),'life-os-decision-test-'))
  process.env.LIFE_OS_DB_PATH = join(root,'test.db')
  const {db,applyWrite,allPrinciples,allDecisions,allMbtiSelfReports,allMbtiSnapshots} = await import('../server/db.ts')
  t.after(()=>{db.close();rmSync(root,{recursive:true,force:true})})
  for (const lifecycleStatus of ['formal','experiment','archived','draft']) applyWrite({kind:'principle.add',title:`原则-${lifecycleStatus}`,lifecycleStatus})
  const ids=Object.fromEntries(allPrinciples().filter((p)=>p.title.startsWith('原则-')).map((p)=>[p.lifecycleStatus,p.id]))
  const principleId = (status)=>ids[status]
  const op = {kind:'decision.add',question:'是否尝试',principleIds:[principleId('formal')],conclusion:'做',reason:'低成本可逆',pros:[{text:'学习',weight:4}],cons:[{text:'时间',weight:2}]}
  applyWrite({...op,clarifications:[{question:'成本？',answer:'30分钟'}],experiment:{hypothesis:'尝试有帮助',expectedResult:'完成一次尝试',reviewDueAt:Date.now()+14*86400000}})
  let first = allDecisions()[0]
  assert.equal(first.experimentStatus,'experiment')
  assert.ok(first.reviewDueAt>Date.now()+13*86400000)
  assert.equal(first.basis.principles[0].title,'原则-formal')
  assert.equal(first.basis.clarifications[0].answer,'30分钟')
  db.prepare("UPDATE principles SET title='改名后' WHERE id=?").run(principleId('formal'))
  assert.equal(allDecisions()[0].basis.principles[0].title,'原则-formal')
  for (const status of ['archived','draft','experiment']) assert.throws(()=>applyWrite({...op,principleIds:[principleId(status)]}),/未获准/)
  applyWrite({...op,principleIds:[principleId('experiment')],includeExperiments:true})
  assert.equal(allDecisions().length,2)
  assert.throws(()=>applyWrite({...op,principleIds:[99999]}),/不存在/)
  assert.equal(allDecisions().length,2)
  applyWrite({kind:'decision.experiment.update',id:first.id,experimentStatus:'reviewed',hypothesis:first.hypothesis,expectedResult:first.expectedResult,actualResult:'未完成',reviewDueAt:first.reviewDueAt,processReview:'当时判断合理',outcomeFactors:'突发停电'})
  first = allDecisions().find((d)=>d.id===first.id)
  assert.equal(first.actualResult,'未完成')
  assert.equal(first.processReview,'当时判断合理')
  assert.equal(first.outcomeFactors,'突发停电')
  assert.equal(first.basis.reason,'低成本可逆')
  applyWrite({kind:'mbti.self_report',mbtiType:'INFP'})
  const report=allMbtiSelfReports()[0]
  const mbti={kind:'mbti.save',mbtiType:'INFP',targetType:'INTP',axes:{E:40,S:40,T:40,J:40},summary:'倾向测试',selfReportId:report.id,sourceFingerprint:mbtiSourceFingerprint(allPrinciples(),allDecisions(),report),sourceEvidence:[{kind:'principle',id:principleId('formal'),quote:'改名后',reason:'测试原则'},{kind:'decision',id:first.id,quote:'低成本可逆',reason:'测试决策'}],sourcePrinciples:allPrinciples().length,sourceDecisions:allDecisions().length}
  applyWrite(mbti)
  assert.equal(allMbtiSnapshots()[0].sourceEvidence[0].title,'改名后')
  db.prepare("UPDATE principles SET title='再改一次' WHERE id=?").run(principleId('formal'))
  assert.throws(()=>applyWrite(mbti),/来源/)
  db.prepare('DELETE FROM principles WHERE id=?').run(principleId('formal'))
  assert.equal(allDecisions().find((d)=>d.id===first.id).basis.principles[0].title,'原则-formal')
})
test('推荐必须满足项目进行中及全部前置任务完成',()=>{
  const project={id:2,status:'active'}
  const blocked={id:1,status:'todo',projectId:2,dependsOnIds:[3]}
  assert.equal(canStartAction(blocked,[{id:3,status:'todo'}],[project]),false)
  assert.equal(canStartAction(blocked,[{id:3,status:'done'}],[project]),true)
  assert.equal(canStartAction(blocked,[{id:3,status:'done'}],[{...project,status:'completed'}]),false)
  assert.equal(canStartAction(blocked,[],[project]),false)
  assert.equal(canStartAction({status:'todo'},[],[]),true)
})
