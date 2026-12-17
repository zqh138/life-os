import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { BackupStore } from '../server/backups.ts'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'life-os-backup-test-'))
  const db = new DatabaseSync(join(root, 'test.db'))
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE records(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT); INSERT INTO records(title) VALUES (\'原记录\')')
  const store = new BackupStore(db, join(root, 'backups'))
  t.after(() => { db.close(); rmSync(root, {recursive:true, force:true}) })
  return {db, store, root}
}
test('运行中的WAL数据可备份，预览不改原库，确认后恢复并留安全副本', {timeout:15000}, async (t) => {
  const {db,store} = fixture(t)
  const item = await store.create('manual')
  db.exec("UPDATE records SET title='后来的编辑'")
  const preview = store.preview(item.id)
  assert.equal(preview.backupCounts.records, 1)
  assert.equal(db.prepare('SELECT title FROM records').get().title, '后来的编辑')
  await assert.rejects(store.restore(preview.token, false), /确认/)
  const result = await store.restore(preview.token, true)
  assert.equal(db.prepare('SELECT title FROM records').get().title, '原记录')
  assert.ok(store.list().some((i) => i.id === result.safetyBackupId))
  await assert.rejects(store.restore(preview.token, true), /过期/)
  db.exec("INSERT INTO records(title) VALUES ('新记录')")
  assert.equal(db.prepare('SELECT max(id) AS id FROM records').get().id, 2)
})
test('预览后数据变化必须重新确认，不允许覆盖新数据', async (t) => {
  const {db,store} = fixture(t)
  const preview = store.preview((await store.create('manual')).id)
  db.exec("INSERT INTO records(title) VALUES ('不要丢失')")
  await assert.rejects(store.restore(preview.token, true), /变化/)
  assert.equal(db.prepare('SELECT count(*) AS n FROM records').get().n, 2)
})
test('路径穿越、损坏备份和不兼容结构都被拒绝', async (t) => {
  const {db,store,root} = fixture(t)
  assert.throws(() => store.preview('../test.db'), /无效/)
  const item = await store.create('manual')
  db.exec('ALTER TABLE records ADD COLUMN newer TEXT')
  assert.throws(() => store.preview(item.id), /结构/)
  writeFileSync(join(root, 'backups', item.id), 'not sqlite')
  assert.throws(() => store.preview(item.id))
})
test('自动备份同日幂等，保留7日4周；手动及恢复前备份不被清理', {timeout:20000}, async (t) => {
  const {store} = fixture(t)
  const manual = await store.create('manual')
  for (let day=1;day<=35;day++) await store.auto(new Date(2026,8,day,12))
  await store.auto(new Date(2026,9,5,12))
  const items = store.list()
  assert.equal(items.filter((i) => i.kind==='daily').length, 7)
  assert.equal(items.filter((i) => i.kind==='weekly').length, 4)
  assert.ok(items.some((i)=>i.id===manual.id))
  const before = items.length
  await store.auto(new Date(2026,9,5,13))
  assert.equal(store.list().length, before)
})
test('升级后同日自动备份保留旧副本并生成兼容结构', async (t) => {
  const {db,store,root}=fixture(t)
  const day=new Date(2026,9,3,12)
  await store.auto(day)
  db.exec('ALTER TABLE records ADD COLUMN new_field TEXT')
  await store.auto(day)
  assert.equal(readdirSync(join(root,'backups','legacy')).length,2)
  assert.equal(store.preview('daily-2026-10-03.sqlite').backupCounts.records,1)
})
test('管家升级前的备份仍可恢复；明确预告清空派生档案，安全副本可恢复新版管家',async t=>{
  const {db,store}=fixture(t)
  const old=await store.create('manual')
  db.exec("CREATE TABLE steward_settings(project_id INTEGER PRIMARY KEY,payload TEXT); CREATE TABLE steward_memories(project_id INTEGER PRIMARY KEY,payload TEXT); CREATE TABLE steward_runs(id TEXT PRIMARY KEY,payload TEXT); INSERT INTO steward_memories VALUES(1,'current profile')")
  const preview=store.preview(old.id)
  assert.equal(preview.backupCounts.steward_memories,0);assert.match(preview.warnings[0],/清空/)
  const result=await store.restore(preview.token,true)
  assert.equal(db.prepare('SELECT count(*) AS n FROM steward_memories').get().n,0)
  const safety=store.preview(result.safetyBackupId);await store.restore(safety.token,true)
  assert.equal(db.prepare('SELECT payload FROM steward_memories').get().payload,'current profile')
})
