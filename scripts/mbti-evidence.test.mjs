import test from 'node:test'
import assert from 'node:assert/strict'
import { mbtiSourceFingerprint,normalizeSourceEvidence } from '../src/lib/mbti-evidence.ts'
const principles=[{id:1,title:'先小规模验证',lifecycleStatus:'formal'},{id:2,title:'归档规则',lifecycleStatus:'archived'}]
const decisions=[{id:4,question:'先做一次实验',reason:'可逆低成本',conclusion:'做'}]
const evidence=[{kind:'principle',id:1,quote:'小规模验证',reason:'先试再判断'},{kind:'decision',id:4,quote:'可逆低成本',reason:'容许试错'}]
test('证据绑定真实编号及逐字原文；杜撰或归档来源拒绝',()=>{
  const out=normalizeSourceEvidence(evidence,principles,decisions)
  assert.equal(out[0].title,'先小规模验证')
  assert.throws(()=>normalizeSourceEvidence([{...evidence[0],id:99},evidence[1]],principles,decisions),/不存在/)
  assert.throws(()=>normalizeSourceEvidence([{...evidence[0],quote:'必须冒险'},evidence[1]],principles,decisions),/原文/)
  assert.throws(()=>normalizeSourceEvidence([{...evidence[0],id:2,quote:'归档规则'},evidence[1]],principles,decisions),/不存在/)
})
test('记录数量不变的编辑及自述更新，仍让快照来源过期',()=>{
  const report={id:1,mbtiType:'INFP',note:'自述',createdAt:1}
  const first=mbtiSourceFingerprint(principles,decisions,report)
  assert.notEqual(first,mbtiSourceFingerprint([{...principles[0],title:'完全改写'},principles[1]],decisions,report))
  assert.notEqual(first,mbtiSourceFingerprint(principles,[{...decisions[0],reason:'新理由'}],report))
  assert.notEqual(first,mbtiSourceFingerprint(principles,decisions,{...report,mbtiType:'INTP'}))
  assert.equal(first,mbtiSourceFingerprint(principles,decisions,report))
})
