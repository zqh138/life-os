import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { ExperienceStore } from '../server/experience-store.ts'
import { ExperienceJobs, validateReport } from '../server/experience-ai.ts'
import { ExperienceBackups } from '../server/experience-backup.ts'
import { addFollowup, adoptSuggestion, selectContext, contextFresh, contextSelection } from '../server/experience-review.ts'
import { ExperienceApi, exportExperienceMarkdown } from '../server/experiences.ts'
import { reviewFixture } from './experience-review-fixture.mjs'

const options = { scope: 'current', selectedIds: [], web: false, topic: '' }
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'life-os-review-'))
  const db = new DatabaseSync(join(root, 'test.db'))
  db.exec(`CREATE TABLE projects(id INTEGER PRIMARY KEY,title TEXT);
    CREATE TABLE actions(id INTEGER PRIMARY KEY,title TEXT,priority INTEGER,minutes INTEGER,energy TEXT,context TEXT,status TEXT,created_at INTEGER,project_id INTEGER,notes TEXT,done_at INTEGER,updated_at INTEGER);
    CREATE TABLE principles(id INTEGER PRIMARY KEY,title TEXT,category TEXT,note TEXT,created_at INTEGER,trigger_text TEXT,action_text TEXT,boundary_text TEXT,evidence_text TEXT,success_criteria TEXT,lifecycle_status TEXT,review_due_at INTEGER,updated_at INTEGER);
    CREATE TABLE decisions(id INTEGER PRIMARY KEY,question TEXT,category TEXT,conclusion TEXT,reason TEXT,created_at INTEGER,experiment_status TEXT,hypothesis TEXT,expected_result TEXT,actual_result TEXT,process_review TEXT,outcome_factors TEXT,review_due_at INTEGER,updated_at INTEGER);
    INSERT INTO actions(id,title,status,notes) VALUES(1,'周报复盘','done','实际反馈：提纲清晰'),(2,'UNSELECTED_PRIVATE','todo','NEVER_SEND');
    INSERT INTO principles(id,title,note) VALUES(1,'先核对事实','避免仅凭印象判断');
    INSERT INTO decisions(id,question,conclusion,actual_result) VALUES(1,'是否先请同事反馈','做','发现两项遗漏');`)
  const store = new ExperienceStore(db, join(root, 'files'))
  const r = store.create({ title: '项目沟通复盘', day: '2026-10-10', note: '会议中遗漏了两项需求，先听同事反馈，再核对事实。' })
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }) })
  return { db, store, r }
}
function reportFor(store, r, context = []) {
  const sources = [...r.sources, ...context.map(c => c.source)]
  const value = validateReport(reviewFixture(sources), sources)
  const report = { ...value, id: randomUUID(), sourceVersion: r.version, createdAt: Date.now(), scope: 'current', scopeIds: [r.id], sourceRefs: r.sources.map(s => ({ id: s.id, revision: s.revision })), external: [] }
  report.review.context = context
  report.review.model = 'QA_ONLY'
  r.reports.unshift(report); store.save(r)
  return report
}
test('完整复盘：所有章节逐字校验，拒绝虚构证据、参考资料人物和无验收建议', t => {
  const { r } = fixture(t)
  const raw = reviewFixture(r.sources)
  const validated = validateReport(raw, r.sources)
  assert.equal(validated.review.facts.length, 1)
  assert.equal(validated.review.suggestions.length, 1)
  assert.match(validated.review.suggestions[0].id, /^[a-f0-9-]{36}$/)
  for (const section of ['facts','causes','alternatives','changes','suggestions']) {
    const bad = structuredClone(raw); bad.review[section] = [structuredClone(raw.review.suggestions[0])]; bad.review[section][0].citations[0].quote = 'FABRICATED'
    assert.throws(() => validateReport(bad, r.sources), /引用/)
  }
  const bad = structuredClone(raw); bad.review.suggestions[0].reviewDay = '2026-02-31'
  assert.throws(() => validateReport(bad, r.sources), /日期/)
  const reference = r.sources.map(s => ({ ...s, personal: false }))
  assert.throws(() => validateReport(raw, reference), /参考资料/)
})
test('关联资料显式白名单，默认不读取、未选入隐私不发送，快照变化可检测', t => {
  const { db, r } = fixture(t)
  assert.deepEqual(selectContext(db, r.id, options), [])
  const c = selectContext(db, r.id, { ...options, context: { actions:[1], decisions:[1], principles:[1] } })
  assert.equal(c.length, 3); assert.ok(!JSON.stringify(c).includes('NEVER_SEND'))
  assert.equal(contextFresh(db, { review: { context:c } }), true)
  db.prepare('UPDATE actions SET notes=? WHERE id=1').run('执行结果已变化')
  assert.equal(contextFresh(db, { review: { context:c } }), false)
  db.prepare('UPDATE actions SET notes=? WHERE id=1').run('长记录'.repeat(3000))
  const truncated = selectContext(db, r.id, { ...options, context:{actions:[1],decisions:[],principles:[]} })
  assert.ok(truncated[0].source.text.length <= 5000)
  assert.match(truncated[0].source.text, /未发送部分不能用于判断/)
  assert.equal(contextFresh(db, {review:{context:truncated}}), true)
  assert.throws(() => contextSelection({ context: { actions:[1.2], decisions:[], principles:[] } }), /有效/)
  assert.throws(() => contextSelection({ context: { actions:Array(21).fill(1), decisions:[], principles:[] } }), /20/)
})
test('用户纠正/实际结果作为原文保存、旧版本失效、禁止覆盖新编辑', t => {
  const { store, r } = fixture(t); const report = reportFor(store, r)
  const updated = addFollowup(store, r.id, r.version, { kind:'correction', reportId:report.id, text:'不是记忆差，而是会议没有记录议程。' })
  assert.equal(updated.version, r.version + 1); assert.equal(updated.reports[0].stale, true)
  assert.match(updated.sources.at(-1).text, /没有记录议程/)
  assert.throws(() => addFollowup(store, r.id, r.version, { kind:'question', reportId:report.id, text:'旧写入' }), /变化/)
  const result = addFollowup(store, r.id, updated.version, { kind:'result', reportId:report.id, suggestionId:report.review.suggestions[0].id, text:'先写提纲后开会，只遗漏了一项。' })
  assert.equal(result.followups.at(-1).kind, 'result')
  assert.match(result.sources.at(-1).text, /预期验收/)
  assert.match(result.sources.at(-1).text, /实际结果/)
  assert.throws(() => addFollowup(store, r.id, result.version, { kind:'result', reportId:report.id, text:'没有建议关联' }), /指定/)
})
test('确认采纳：真实实体新增，草稿而非强制决策，重试不重复，过期依据拒绝', t => {
  const { store, db, r } = fixture(t); const report = reportFor(store, r)
  const input = { reportId:report.id, suggestionId:report.review.suggestions[0].id, title:'沟通前核对提纲', detail:'写下需求\n请同事核对', minutes:20, reviewDay:'2026-10-13' }
  assert.throws(() => adoptSuggestion(store, r.id, r.version, { ...input, target:'action' }), /确认/)
  assert.throws(() => adoptSuggestion(store, r.id, r.version, { ...input, confirmed:true, target:'constructor' }), /确认/)
  for (const target of ['action','decision','principle']) {
    adoptSuggestion(store, r.id, r.version, { ...input, target, confirmed:true })
    adoptSuggestion(store, r.id, r.version, { ...input, target, confirmed:true })
  }
  assert.equal(db.prepare('SELECT count(*) n FROM actions').get().n, 3)
  assert.equal(db.prepare('SELECT count(*) n FROM decisions').get().n, 2)
  assert.equal(db.prepare('SELECT count(*) n FROM principles').get().n, 2)
  assert.equal(db.prepare('SELECT conclusion FROM decisions WHERE id=2').get().conclusion, '待决策')
  assert.equal(db.prepare('SELECT lifecycle_status FROM principles WHERE id=2').get().lifecycle_status, 'draft')
  assert.equal(store.get(r.id).adoptions.length, 3)
  assert.match(db.prepare('SELECT notes FROM actions WHERE id=3').get().notes, /验收/)
  const fresh = store.create({ title:'另外一条', day:'2026-10-10', note:'项目进展' }); const other = reportFor(store, fresh, selectContext(db, fresh.id, { ...options, context:{ actions:[1], decisions:[], principles:[] } }))
  db.prepare('UPDATE actions SET notes=? WHERE id=1').run('变更')
  assert.throws(() => adoptSuggestion(store, fresh.id, fresh.version, { ...input, reportId:other.id, suggestionId:other.review.suggestions[0].id, target:'action', confirmed:true }), /依据已变化/)
})
test('新增实体与采纳标记在同一事务，保存失败不遗留实体', t => {
  const { store, db, r } = fixture(t); const report = reportFor(store, r)
  const save = store.save; store.save = () => { throw new Error('QA rollback') }
  assert.throws(() => adoptSuggestion(store, r.id, r.version, { reportId:report.id, suggestionId:report.review.suggestions[0].id, target:'action', confirmed:true, title:'rollback', detail:'step', minutes:10, reviewDay:'2026-10-13' }), /rollback/)
  store.save = save
  assert.equal(db.prepare('SELECT count(*) n FROM actions').get().n, 2)
  assert.equal(store.get(r.id).adoptions, undefined)
})
test('完整扩展 ZIP 恢复、Markdown 和删除引用清除派生内容', t => {
  const { store, db, r } = fixture(t); const report = reportFor(store, r)
  const updated = addFollowup(store, r.id, r.version, { kind:'result', reportId:report.id, suggestionId:report.review.suggestions[0].id, text:'实际完成' })
  const markdown = exportExperienceMarkdown(updated)
  assert.match(markdown, /素材覆盖/); assert.match(markdown, /可验证建议/); assert.match(markdown, /实际完成/)
  const bytes = new ExperienceBackups(store).export()
  const target = fixture(t); const backup = new ExperienceBackups(target.store)
  backup.restore(backup.preview(bytes).token)
  assert.equal(target.store.get(r.id).followups[0].text, '实际完成')
  const entries = unzipSync(bytes); const manifest = JSON.parse(strFromU8(entries['manifest.json']))
  manifest.records[0].reports[0].review.apiKey = 'HIDDEN_KEY'
  entries['manifest.json'] = strToU8(JSON.stringify(manifest))
  assert.throws(() => backup.preview(zipSync(entries)), /未知字段/)
  const b = store.create({title:'关联复盘', day:'2026-10-11', note:'follow'}); const bReport = reportFor(store,b)
  bReport.scopeIds.push(r.id); bReport.review.causes = report.review.causes; store.save(b)
  store.delete(r.id, updated.version)
  assert.equal(store.get(b.id).reports[0].review, undefined)
  assert.equal(db.prepare('SELECT count(*) n FROM actions').get().n, 2)
})
test('真实 HTTP 模型协议：完整报告、追问和结果进入下一次上下文，无历史 AI 事实', {timeout:20000}, async t => {
  const { store, r } = fixture(t); const requests=[]
  const server=createServer(async(req,res)=>{const chunks=[];for await(const c of req)chunks.push(c);const data=JSON.parse(Buffer.concat(chunks));const payload=JSON.parse(data.messages[1].content);requests.push(payload);res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(reviewFixture(payload.sources))}}]}))})
  await new Promise(done=>server.listen(0,'127.0.0.1',done));t.after(()=>{server.closeAllConnections();server.close()})
  const cfg={baseURL:`http://127.0.0.1:${server.address().port}/v1`, apiKey:'QA_ONLY', model:'qa-model'}
  const jobs=new ExperienceJobs(store);t.after(()=>jobs.stopAll())
  const wait=async()=>{const end=Date.now()+15000;while(jobs.busy){assert.ok(Date.now()<end);await new Promise(done=>setTimeout(done,20))}}
  jobs.start(r.id,r.version,{text:cfg},options);await wait()
  let current=store.get(r.id);assert.equal(current.status,'complete');assert.equal(current.reports[0].review.model,'qa-model')
  const report=current.reports[0]
  current=addFollowup(store,r.id,current.version,{kind:'correction',reportId:report.id,text:'QA_CORRECTION_TOKEN：只有议程遗漏，不是能力低。'})
  jobs.start(r.id,current.version,{text:cfg},options);await wait()
  current=store.get(r.id);assert.equal(current.reports.length,2)
  assert.ok(JSON.stringify(requests[1].sources).includes('QA_CORRECTION_TOKEN'))
  assert.ok(!JSON.stringify(requests[1].sources).includes('可能的原因'))
  assert.ok(!JSON.stringify(current).includes('apiKey'))
})
test('实际 HTTP API 追问端点，版本错误不会覆盖输入或新增任务', {timeout:10000}, async t => {
  const { store, db, r }=fixture(t);const report=reportFor(store,r)
  const api=new ExperienceApi(db,store.directory)
  const server=createServer((req,res)=>api.handle(req,res,new URL(req.url,'http://localhost')))
  await new Promise(done=>server.listen(0,'127.0.0.1',done));t.after(()=>{api.jobs.stopAll();server.closeAllConnections();server.close()})
  const post=(path,data)=>fetch(`http://127.0.0.1:${server.address().port}/api/experiences${path}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  let res=await post('/followup',{id:r.id,version:r.version,kind:'question',reportId:report.id,text:'能解释原因吗？'})
  assert.equal(res.status,200);const updated=await res.json();assert.equal(updated.version,r.version+1)
  res=await post('/followup',{id:r.id,version:r.version,kind:'question',reportId:report.id,text:'旧请求'})
  assert.equal(res.status,400)
  assert.equal(db.prepare('SELECT count(*) n FROM actions').get().n,2)
})
