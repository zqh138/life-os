import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { zipSync, unzipSync, strFromU8, strToU8 } from 'fflate'
import { ExperienceStore, identifyFile } from '../server/experience-store.ts'
import { ExperienceJobs, parseLocal, pickSources, validateReport } from '../server/experience-ai.ts'
import { ExperienceBackups } from '../server/experience-backup.ts'
import { ExperienceApi, exportExperienceMarkdown } from '../server/experiences.ts'
import { publicAddress, readPublicPage } from '../server/experience-research.ts'
import { BackupStore } from '../server/backups.ts'
import { documents, mockReport } from './experience-fixtures.mjs'
import { quoteSpanIndices } from '../src/lib/experience-quote.ts'
const options={scope:'current',selectedIds:[],web:false,topic:''}
test('PDF引用匹配整句或连续文字层，不误高亮散落的图表数字',()=>{
  const quote='分段复听后，后半句正确率从 38% 提升到 75%。'
  assert.deepEqual(quoteSpanIndices([quote,'整句首听','38%','分段复听','75%'],quote),[0])
  assert.deepEqual(quoteSpanIndices(['she changed','her plan','after checking the timetable.'],'SHE changed her plan after checking the timetable.'),[0,1,2])
  assert.deepEqual(quoteSpanIndices(['38%','其他内容','75%'],quote),[])
  assert.deepEqual(quoteSpanIndices(['重复句子','重复句子'],'重复句子'),[0])
  assert.deepEqual(quoteSpanIndices(['任意内容'],''),[])
})
function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'life-os-experience-test-'));const db=new DatabaseSync(join(root,'test.db'))
  db.exec("PRAGMA journal_mode=WAL;CREATE TABLE projects(id INTEGER PRIMARY KEY,title TEXT);INSERT INTO projects VALUES(1,'英语四级'),(2,'其他项目')")
  const store=new ExperienceStore(db,join(root,'files'))
  t.after(()=>{db.close();rmSync(root,{recursive:true,force:true})})
  return {root,db,store}
}
const create=(store,note='今天练了两段听力，长句后半段经常漏听。',projectId=1)=>store.create({title:'四级听力复盘',day:'2026-10-10',projectId,note})
async function waitJobs(jobs,limit=15000) {const end=Date.now()+limit;while(jobs.busy){assert.ok(Date.now()<end,'job deadline');await new Promise(r=>setTimeout(r,20))}}
async function mock(t, handler) {
  const requests=[];const server=createServer(async(req,res)=>{
    const parts=[];for await(const chunk of req)parts.push(chunk);const bytes=Buffer.concat(parts);requests.push({url:req.url,body:bytes.toString()})
    if(handler)return handler(req,res,bytes)
    let result
    if(req.url.endsWith('/audio/transcriptions'))result={text:'长句后半段经常漏听。',segments:[{start:0,end:1,text:'长句后半段经常漏听。'}]}
    else {const data=JSON.parse(bytes);const user=data.messages[1].content;result={choices:[{message:{content:Array.isArray(user)?'QA ONLY：长句后半段经常漏听。':JSON.stringify(mockReport(JSON.parse(user).sources))}}]}}
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(result))
  });await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close()})
  const cfg={baseURL:`http://127.0.0.1:${server.address().port}/v1`,apiKey:'QA_ONLY_KEY',model:'qa-test'}
  return {cfg,requests}
}
test('日期、文件签名、原件与乐观版本保护',t=>{
  const {store}=fixture(t);assert.throws(()=>store.create({title:'x',day:'2026-02-31'}),/日期/)
  assert.throws(()=>identifyFile('fake.png',Buffer.from('html')),/格式/)
  const r=create(store);const updated=store.update(r.id,r.version,{note:'新编辑'})
  assert.throws(()=>store.update(r.id,r.version,{note:'旧编辑'}),/变化/);assert.equal(updated.sources[0].revision,2)
  assert.throws(()=>store.path('../outside'),/无效/)
})
test('九种真实格式：文本PDF、扫描PDF、PNG、JPG、HEIC、DOCX、TXT、MD、WAV', {timeout:60000},async t=>{
  const {root}=fixture(t);const docs=documents(root)
  for(const [name,bytes]of Object.entries(docs)){
    const path=join(root,name);writeFileSync(path,bytes);const kind=identifyFile(name,bytes)
    const result=await parseLocal(kind,path,AbortSignal.timeout(10000))
    if(name==='练习.pdf'){assert.equal(result.pages.length,4);assert.match(result.pages[1].text,/long sentences/)}
    else if(name==='扫描.pdf')assert.ok(result.pages[0].image.length>1000)
    else if(kind.kind==='image')assert.ok(result.image.length>1000)
    else if(kind.kind==='audio')assert.equal(result.duration,1)
    else assert.ok(result.text.length>10,name)
  }
})
test('范围先过滤；不检索旧AI结论；超预算不静默发送',t=>{
  const {store}=fixture(t);const a=create(store);const b=create(store,'同项目');const c=create(store,'秘密内容',2)
  a.reports=[{summary:'OLD_AI_NEVER_RETRIEVE'}]
  assert.deepEqual(pickSources([a,b,c],a,options).sources.map(s=>s.recordId),[a.id])
  assert.deepEqual(new Set(pickSources([a,b,c],a,{...options,scope:'project'}).sources.map(s=>s.recordId)),new Set([a.id,b.id]))
  assert.ok(!JSON.stringify(pickSources([a,b,c],a,{...options,scope:'selected',selectedIds:[b.id]})).includes('秘密'))
  assert.ok(!JSON.stringify(pickSources([a,b,c],a,{...options,scope:'all'})).includes('OLD_AI'))
  b.sources[0].text='x'.repeat(60001);assert.equal(pickSources([a,b],a,{...options,scope:'all'}).omitted,1)
})
test('拒绝伪造引用与把试题人物当用户证据',t=>{
  const {store}=fixture(t);const r=create(store);const src=r.sources[0];const report=mockReport([src])
  assert.ok(validateReport(report,[src]).findings[0].citations[0].confirmed)
  report.findings[0].citations[0].quote='根本没有这句话';assert.throws(()=>validateReport(report,[src]),/原文/)
  src.personal=false;report.findings[0].citations[0].quote=src.text;assert.throws(()=>validateReport(report,[src]),/参考资料/)
})
test('演示样例仅可分析本身，不进入真实经历的任何历史范围；ZIP保留演示标记',t=>{
  const a=fixture(t);const b=fixture(t);const real=create(a.store,'真实经历');const demo=create(a.store,'SYNTHETIC_DEMO');demo.demo=true;a.store.save(demo)
  for(const scope of ['project','selected','all']) {
    const picked=pickSources(a.store.all(),real,{...options,scope,selectedIds:[demo.id]})
    assert.ok(picked.sources.every(s=>s.recordId===real.id))
  }
  assert.ok(pickSources(a.store.all(),demo,options).sources.some(s=>s.recordId===demo.id))
  const backup=new ExperienceBackups(b.store);const preview=backup.preview(new ExperienceBackups(a.store).export());backup.restore(preview.token)
  assert.equal(b.store.get(demo.id).demo,true)
  const entries=unzipSync(new ExperienceBackups(a.store).export());const manifest=JSON.parse(strFromU8(entries['manifest.json']));manifest.records.find(r=>r.id===demo.id).demo='false';entries['manifest.json']=strToU8(JSON.stringify(manifest))
  assert.throws(()=>backup.preview(zipSync(entries)),/结构无效/)
})
test('实际HTTP多模态识别+音频转录+文本分析，一次批次一个报告；Key不落库', {timeout:30000},async t=>{
  const {store,root}=fixture(t);const {cfg,requests}=await mock(t);const docs=documents(root,false)
  let r=create(store);r=store.attach(r.id,r.version,['扫描.pdf','笔记.png','复盘.wav','笔记.docx','笔记.txt'].map(name=>({name,bytes:docs[name],personal:false})))
  const jobs=new ExperienceJobs(store);t.after(()=>jobs.stopAll());jobs.start(r.id,r.version,{text:cfg,vision:cfg,audio:cfg},options);await waitJobs(jobs)
  const result=store.get(r.id);assert.equal(result.status,'complete',result.error);assert.equal(result.reports.length,1)
  assert.equal(result.files.every(f=>f.status==='ready'),true);assert.equal(requests.filter(r=>r.url.includes('chat')&&!r.body.includes('image_url')).length,1)
  assert.ok(requests.some(r=>r.body.includes('data:image/jpeg;base64,')));assert.ok(result.sources.some(s=>s.method==='transcription'&&s.start===0&&s.end===1))
  assert.ok(!JSON.stringify(result).includes('QA_ONLY_KEY'));assert.ok(result.sources.filter(s=>s.fileId).every(s=>!s.confirmed))
})
test('缺配置仍保存原件及HEIC可看预览，部分失败明确显示', {timeout:30000},async t=>{
  const {store,root}=fixture(t);const {cfg}=await mock(t);const docs=documents(root);let r=create(store)
  r=store.attach(r.id,r.version,[{name:'笔记.heic',bytes:docs['笔记.heic'],personal:false}]);const jobs=new ExperienceJobs(store);t.after(()=>jobs.stopAll())
  jobs.start(r.id,r.version,{text:cfg},options);await waitJobs(jobs);r=store.get(r.id)
  assert.equal(r.status,'partial');assert.equal(r.files[0].status,'waiting-config');assert.ok(r.files[0].preview);assert.ok(existsSync(store.path(r.files[0].id)))
  const empty=create(store,'');jobs.start(empty.id,empty.version,{text:{baseURL:'',apiKey:'',model:''}},options);await waitJobs(jobs);assert.equal(store.get(empty.id).status,'waiting-config')
})
test('取消会中止请求；源版本变化禁止旧AI写回', {timeout:20000},async t=>{
  const {store}=fixture(t);let release;let started;const entered=new Promise(r=>started=r);const gate=new Promise(r=>release=r)
  const {cfg}=await mock(t,async(_req,res,bytes)=>{started();await gate;if(!res.destroyed){const sources=JSON.parse(JSON.parse(bytes).messages[1].content).sources;res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(mockReport(sources))}}]}))}})
  let r=create(store);const jobs=new ExperienceJobs(store);t.after(()=>jobs.stopAll());jobs.start(r.id,r.version,{text:cfg},options);await entered
  store.update(r.id,r.version,{note:'最新内容'});release();await waitJobs(jobs);assert.equal(store.get(r.id).note,'最新内容');assert.equal(store.get(r.id).reports.length,0)
  jobs.start(r.id,store.get(r.id).version,{text:cfg},options);jobs.cancel(r.id);await waitJobs(jobs);assert.equal(store.get(r.id).status,'cancelled')
})
test('重启只标记中断，不重新计费',t=>{const {store,db,root}=fixture(t);const r=create(store);r.status='analyzing';store.save(r);const reopened=new ExperienceStore(db,join(root,'files'));assert.equal(reopened.get(r.id).status,'interrupted')})
test('完整ZIP跨库恢复原件/纠正/报告；冲突保留；本机删除不复活；删引用派生正文', {timeout:20000},async t=>{
  const a=fixture(t);const b=fixture(t);const {cfg}=await mock(t);let r=create(a.store);r=a.store.attach(r.id,r.version,[{name:'笔记.txt',bytes:Buffer.from('笔记原文件'),personal:true}])
  const jobs=new ExperienceJobs(a.store);t.after(()=>jobs.stopAll());jobs.start(r.id,r.version,{text:cfg},options);await waitJobs(jobs);r=a.store.get(r.id)
  a.store.update(r.id,r.version,{sourceId:r.sources.find(s=>s.fileId).id,text:'纠正后的文字',confirmed:true});r=a.store.get(r.id)
  const backup=new ExperienceBackups(a.store);const zip=backup.export();const dest=new ExperienceBackups(b.store);const preview=dest.preview(zip);assert.equal(b.store.all().length,0);assert.equal(preview.added,1);dest.restore(preview.token)
  const restored=b.store.get(r.id);assert.deepEqual(restored.sources,r.sources);assert.deepEqual(restored.reports,r.reports);assert.equal(b.store.file(r.id,r.files[0].id,false).bytes.toString(),'笔记原文件')
  assert.equal(dest.preview(zip).conflicts,1)
  const dependent=create(b.store,'另一条');dependent.reports=[{...restored.reports[0],scopeIds:[r.id],summary:'隐私正文',findings:[{title:'隐私',detail:'隐私正文',aboutUser:true,citations:[]}]}];b.store.save(dependent)
  b.store.delete(r.id,restored.version);assert.equal(b.store.get(dependent.id).reports[0].incomplete,true);assert.ok(!JSON.stringify(b.store.get(dependent.id)).includes('隐私正文'))
  const deleted=dest.preview(zip);assert.equal(deleted.deleted,1);assert.equal(dest.restore(deleted.token).added,0)
})
test('损坏、路径穿越、隐藏Key备份与预览后写入均拒绝',t=>{
  const {store}=fixture(t);const r=create(store);const backup=new ExperienceBackups(store);const zip=backup.export()
  const archive=unzipSync(zip);const manifest=JSON.parse(strFromU8(archive['manifest.json']));manifest.records[0].sources[0].apiKey='FORBIDDEN';archive['manifest.json']=strToU8(JSON.stringify(manifest));assert.throws(()=>backup.preview(zipSync(archive)),/未知字段/)
  assert.throws(()=>backup.preview(zipSync({'../escape':strToU8('x')})),/越界/)
  const preview=backup.preview(zip);store.update(r.id,r.version,{note:'new'});assert.throws(()=>backup.restore(preview.token),/变化/)
})
test('恢复时保留本机冲突来源：旧引用标记过期，缺失来源清除派生内容',async t=>{
  const a=fixture(t);const b=fixture(t);const {cfg}=await mock(t);let first=create(a.store);const jobs=new ExperienceJobs(a.store);t.after(()=>jobs.stopAll())
  jobs.start(first.id,first.version,{text:cfg},options);await waitJobs(jobs);first=a.store.get(first.id)
  const dependent=create(a.store,'依赖另一条经历');dependent.reports=[{...first.reports[0],scopeIds:[first.id]}];a.store.save(dependent)
  b.store.save(first);b.store.update(first.id,first.version,{note:'本机最新描述'})
  const dest=new ExperienceBackups(b.store);const preview=dest.preview(new ExperienceBackups(a.store).export());dest.restore(preview.token)
  assert.equal(b.store.get(dependent.id).reports[0].stale,true);assert.equal(b.store.get(first.id).note,'本机最新描述')
  const c=fixture(t);a.store.db.prepare('DELETE FROM experience_records WHERE id=?').run(first.id)
  const missing=new ExperienceBackups(c.store);const p=missing.preview(new ExperienceBackups(a.store).export());missing.restore(p.token)
  const report=c.store.get(dependent.id).reports[0];assert.equal(report.incomplete,true);assert.equal(report.findings.length,0);assert.equal(report.sourceRefs.length,0)
})
test('旧SQLite快照兼容，恢复不回滚经历资料', {timeout:20000},async t=>{
  const {db,store,root}=fixture(t);const backups=new BackupStore(db,join(root,'backups'));const old=await backups.create('manual');const r=create(store)
  db.exec("UPDATE projects SET title='后来' WHERE id=1");const preview=backups.preview(old.id);await backups.restore(preview.token,true);assert.equal(store.get(r.id).note,r.note)
})
test('SSRF禁止本机、内网、保留地址；公开IP可分类；Markdown按所选版本',async t=>{
  const {store}=fixture(t);for(const ip of ['127.0.0.1','10.1.1.1','192.168.1.1','::1','::ffff:127.0.0.1','2001:db8::1'])assert.equal(publicAddress(ip),false,ip)
  assert.equal(publicAddress('8.8.8.8'),true);await assert.rejects(readPublicPage('http://127.0.0.1/private',AbortSignal.timeout(1000)),/拒绝/)
  const r=create(store);r.reports=[{id:'latest',summary:'new',findings:[],warnings:[],questions:[],nextSteps:[],external:[]},{id:'old',summary:'old',findings:[],warnings:[],questions:[],nextSteps:[],external:[]}];assert.match(exportExperienceMarkdown(r,'old'),/old/);assert.throws(()=>exportExperienceMarkdown(r,'missing'),/版本/)
})
test('实际API：multipart保存、分页、文件Range、错误配置、完整ZIP', {timeout:20000},async t=>{
  const {db,root}=fixture(t);const api=new ExperienceApi(db,join(root,'api-files'));const server=createServer((req,res)=>api.handle(req,res,new URL(req.url,'http://localhost')));await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{api.jobs.stopAll();server.closeAllConnections();server.close()})
  const base=`http://127.0.0.1:${server.address().port}/api/experiences`;const post=async(path,data)=>{const res=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});return res.json()}
  const r=await post('/create',{title:'API验收',day:'2026-10-10',note:'我的记录'});const form=new FormData();form.append('id',r.id);form.append('version',String(r.version));form.append('personal','false');form.append('files',new Blob(['QA ONLY文本']),'中文.txt')
  const attached=await(await fetch(base+'/upload',{method:'POST',body:form})).json();assert.equal(attached.files[0].name,'中文.txt')
  const range=await fetch(base+`/file?record=${r.id}&file=${attached.files[0].id}`,{headers:{Range:'bytes=0-1'}});assert.equal(range.status,206);assert.equal((await range.arrayBuffer()).byteLength,2)
  const list=await(await fetch(base)).json();assert.equal(list.total,1);assert.deepEqual(list.items[0].sources,[])
  const wrong=await post('/analyze',{id:r.id,version:2,models:{},options});assert.match(wrong.error,/配置/)
  const zip=await fetch(base+'/backup');assert.equal(zip.headers.get('content-type'),'application/zip');assert.ok((await zip.arrayBuffer()).byteLength>100)
  db.exec("INSERT INTO projects(id,title) VALUES(99,'分页项目')")
  for(let i=0;i<45;i++) api.store.create({title:`项目记录${i}`,day:'2026-10-10',projectId:99,note:'真实记录'})
  const byProject=await(await fetch(base+'?projectId=99&limit=200')).json();assert.equal(byProject.items.length,45);assert.equal(byProject.total,45);assert.ok(byProject.items.every(r=>r.projectId===99))
  const invalid=await fetch(base+'?projectId=invalid');assert.equal(invalid.status,400)
})
