import { test } from 'node:test'
import assert from 'node:assert/strict'
import { INTRO_PREFERENCE_KEY, INTRO_DURATION_MS, INTRO_EXIT_MS, INTRO_REDUCED_DURATION_MS, INTRO_REDUCED_EXIT_MS, isIntroEnabled, saveIntroPreference } from '../src/lib/startup-intro.ts'

test('新用户默认播放，关闭与重新启用均持久化', () => {
  const entries = new Map()
  const storage = { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) }
  assert.equal(isIntroEnabled(storage), true)
  assert.equal(saveIntroPreference(storage, false), true)
  assert.equal(entries.get(INTRO_PREFERENCE_KEY), '0')
  assert.equal(isIntroEnabled(storage), false)
  assert.equal(saveIntroPreference(storage, true), true)
  assert.equal(isIntroEnabled(storage), true)
})

test('存储异常不阻挡进入，不伪报保存成功', () => {
  const storage = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
  assert.equal(isIntroEnabled(storage), false)
  assert.equal(saveIntroPreference(storage, false), false)
})

test('正常与减少动态都有有限的总时长和退出预算', () => {
  assert.equal(INTRO_DURATION_MS, 4500)
  assert.ok(INTRO_EXIT_MS > 0 && INTRO_EXIT_MS < INTRO_DURATION_MS)
  assert.ok(INTRO_REDUCED_DURATION_MS <= 1000)
  assert.ok(INTRO_REDUCED_EXIT_MS > 0 && INTRO_REDUCED_EXIT_MS < INTRO_REDUCED_DURATION_MS)
})
