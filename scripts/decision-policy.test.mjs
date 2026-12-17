import test from 'node:test'
import assert from 'node:assert/strict'
import { decisionPrinciples, normalizeDecisionAdvice, parseDecisionDraft } from '../src/lib/decision-policy.ts'

test('正式默认；实验显式开启；归档与草稿永不进入决策匹配', () => {
  const items = ['formal', 'experiment', 'archived', 'draft'].map((lifecycleStatus) => ({ lifecycleStatus }))
  assert.deepEqual(decisionPrinciples(items).map((p) => p.lifecycleStatus), ['formal'])
  assert.deepEqual(decisionPrinciples(items, true).map((p) => p.lifecycleStatus), ['formal', 'experiment'])
})
test('缺关键信息的回应不允许混入结论；格式坏不装成功', () => {
  assert.deepEqual(normalizeDecisionAdvice({ status: 'clarify', questions: ['成本？', '成本？'], advice: '应该做' }), { status: 'clarify', questions: ['成本？'], advice: '' })
  assert.throws(() => normalizeDecisionAdvice({ status: 'clarify', questions: [] }))
  assert.throws(() => normalizeDecisionAdvice({ status: 'advice', advice: '' }))
})
test('MBTI实验草稿保留复盘期限并验证非法期限', () => {
  assert.equal(parseDecisionDraft(JSON.stringify({title:'先尝试', detail:'验证假设', reviewDays:14})).reviewDays, 14)
  assert.equal(parseDecisionDraft(JSON.stringify({title:'先尝试', detail:'验证假设', reviewDays:-2})).reviewDays, 7)
  assert.equal(parseDecisionDraft('{broken'), null)
})
