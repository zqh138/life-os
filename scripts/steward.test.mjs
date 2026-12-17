import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { StewardService, validateStewardOutput } from '../server/steward.ts';
import { ExperienceStore } from '../server/experience-store.ts';
const day = Date.parse('2026-10-11T09:00:00+08:00');
const scope = { experiences: true, actions: true, decisions: [1], principles: [1] };
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(),'life-os-steward-'));
  const db = new DatabaseSync(join(root,'test.db'));
  db.exec(`CREATE TABLE projects(id INTEGER PRIMARY KEY,title TEXT,objective TEXT,status TEXT);
    CREATE TABLE actions(id INTEGER PRIMARY KEY,title TEXT,status TEXT,minutes INTEGER,notes TEXT,done_at INTEGER,updated_at INTEGER,project_id INTEGER);
    CREATE TABLE decisions(id INTEGER PRIMARY KEY,question TEXT,conclusion TEXT,reason TEXT,hypothesis TEXT,expected_result TEXT,actual_result TEXT,process_review TEXT,outcome_factors TEXT,updated_at INTEGER);
    CREATE TABLE principles(id INTEGER PRIMARY KEY,title TEXT,note TEXT,trigger_text TEXT,action_text TEXT,boundary_text TEXT,evidence_text TEXT,success_criteria TEXT,lifecycle_status TEXT,updated_at INTEGER);
    CREATE TABLE action_plan_meta(action_id INTEGER PRIMARY KEY,payload TEXT);
    INSERT INTO projects VALUES(1,'英语四级','通过考试','active'),(2,'PRIVATE_PROJECT','NEVER_SEND','active');
    INSERT INTO actions VALUES(1,'数字比较听力','todo',30,'实际练习20分钟，10题对6题。',NULL,1,1),(2,'PRIVATE_ACTION','todo',30,'NEVER_SEND',NULL,1,2);
    INSERT INTO decisions(id,question,conclusion) VALUES(1,'要先学习比较表达吗','做'),(2,'PRIVATE_DECISION','NEVER_SEND');
    INSERT INTO principles(id,title,note) VALUES(1,'先核对实际结果','不要以教材人物判断用户'),(2,'PRIVATE_PRINCIPLE','NEVER_SEND');
    INSERT INTO action_plan_meta VALUES(1,'{"feedback":{"minutes":20,"result":"10题对6题","accuracy":60}}');`);
  const store = new ExperienceStore(db,join(root,'files'));
  const record = store.create({title:'听力练习',day:'2026-10-11',projectId:1,note:'今天漏听了两个行星的距离比较。'});
  store.create({title:'PRIVATE_EXPERIENCE',day:'2026-10-11',projectId:2,note:'NEVER_SEND'});
  let plan = { profile: {goal:'通过四级',baseline:'正确率60%',startDay:'2026-10-11',deadline:'2026-12-12',globalMinutes:90,projectMinutes:60,weekdays:[1,2,3,4,5]},
    fingerprint:'plan-v1',tasks:[{key:'a1',existingId:1,title:'数字比较听力',status:'todo',protected:false,steps:'听一遍',minutes:30,weight:50,why:'训练',stage:'听力',criterion:'记录正确率',dependencies:[],resources:[],slots:[],source:'ai'}] };
  let applied = 0;
  const adapter = { read:()=>structuredClone(plan), preview:(_id,base,tasks)=>{assert.equal(base.fingerprint,plan.fingerprint);plan={...plan,tasks,fingerprint:'plan-v2'};applied++;return {conflicts:[],warnings:[]};} };
  const service = new StewardService(db,store,adapter);
  t.after(()=>{service.stopAll();db.close();rmSync(root,{recursive:true,force:true});});
  return {db,store,record,service,adapter,changePlan:()=>{plan.tasks[0].protected=true;plan.fingerprint='new-edit';},applied:()=>applied};
}
function output(context) {
  const e=context.evidence.find(e=>e.id.startsWith('e_')) ?? context.evidence[0];
  return {summary:'比较表达需要单独练习，实际结果需要进一步验证。',questions:['下一次同类型题正确率是多少？'],memories:[{kind:'inference',text:'比较信息可能需要分项记录',citations:[{id:e.id,quote:e.text.slice(0,30)}]}],suggestions:[{issue:'数字比较容易混淆',explanation:'需要核对实际练习',change:'先分类比较表达，再听写数字',verify:'同类10题记录实际正确率',citations:[{id:e.id,quote:e.text.slice(0,30)}],taskKey:'a1',minutes:25,steps:'分类表达\n听写数字\n记录实际正确率'}]};
}
async function model(t, handler = c=>output(c)) {
  const requests=[];
  const server=createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const body=JSON.parse(Buffer.concat(chunks));const ctx=JSON.parse(body.messages[1].content);requests.push({body,ctx});
    try { const value=await handler(ctx,res);if(value===null)return;res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:typeof value==='string'?value:JSON.stringify(value)}}]})); }
    catch {res.writeHead(500);res.end('QA_ONLY_NOT_REAL_KEY');}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.closeAllConnections();server.close();});
  return { cfg:{baseURL:`http://127.0.0.1:${server.address().port}/v1`,apiKey:'QA_ONLY_NOT_REAL_KEY',model:'mock'},requests };
}
const grant = (f,m,now=day,overrides={}) => f.service.grant({projectId:1,scope,dailyHour:23,publicSearch:false,model:m.cfg,confirmed:true,...overrides},now);

test('真实返回格式：步骤数组、带理由的补问可接受，仍逐字核验证据',async t=>{
  const f=fixture(t),m=await model(t,ctx=>{
    const v=output(ctx);v.questions=[{question:'下次正确率是多少？',reason:'需要验证训练效果'}];
    v.suggestions[0].steps=['分类表达','听写数字','记录实际正确率'];return v;
  });grant(f,m);
  const run=await f.service.analyze(1,false,'手动回顾',day);
  assert.equal(run.state,'complete',run.error);
  assert.equal(run.suggestions[0].steps,'分类表达\n听写数字\n记录实际正确率');
  assert.deepEqual(run.questions,['下次正确率是多少？（需要验证训练效果）']);
  assert.equal(m.requests[0].body.stream,false);
  const v=output(m.requests[0].ctx);v.suggestions[0].steps=[{text:'不能隐式转成字符串'}];
  assert.throws(()=>validateStewardOutput(v,m.requests[0].ctx.evidence,day),/步骤/);
  v.suggestions[0].steps=['训练'];v.questions=[{reason:'没有问题正文'}];
  assert.throws(()=>validateStewardOutput(v,m.requests[0].ctx.evidence,day),/补问/);
  v.questions=[];v.suggestions[0].citations[0].quote='FABRICATED';
  assert.throws(()=>validateStewardOutput(v,m.requests[0].ctx.evidence,day),/引用/);
});
test('接口状态可诊断，不暴露上游错误正文或隐式重试',async t=>{
  for(const status of [400,401,402,403,404,429,500]){
    const f=fixture(t),m=await model(t,(_ctx,res)=>{res.writeHead(status);res.end('QA_ONLY_NOT_REAL_KEY PRIVATE_PROVIDER_BODY');return null;});grant(f,m);
    const run=await f.service.analyze(1,false,'手动回顾',day);
    assert.equal(run.state,'failed');assert.match(run.error,new RegExp(`HTTP ${status}`));
    assert.ok(!run.error.includes('PRIVATE_PROVIDER_BODY'));assert.ok(!run.error.includes(m.cfg.apiKey));
    assert.equal(m.requests.length,1);assert.equal(f.service.view(1,day).manualUsed,1);
  }
});

test('默认关闭、授权严格白名单，密钥不写SQLite，不读取其他项目/聊天/旧AI报告', async t=>{
  const f=fixture(t),m=await model(t);
  assert.equal(f.service.view(1,day).authorized,false);
  await f.service.tick(day);assert.equal(m.requests.length,0);
  await assert.rejects(f.service.analyze(1,true,'变化',day),/未授权/);
  assert.throws(()=>grant(f,m,day,{confirmed:false}),/确认/);
  assert.throws(()=>grant(f,m,day,{scope:{...scope,decisions:[999]}}),/不存在/);
  const r=f.store.get(f.record.id);r.reports=[{summary:'OLD_AI_MUST_NOT_SEND'}];f.store.save(r);
  grant(f,m);const run=await f.service.analyze(1,false,'手动回顾',day);
  assert.equal(run.state,'complete');assert.equal(m.requests.length,1);
  const sent=JSON.stringify(m.requests[0].ctx);
  assert.ok(!sent.includes('PRIVATE_'));assert.ok(!sent.includes('NEVER_SEND'));assert.ok(!sent.includes('OLD_AI_MUST_NOT_SEND'));
  assert.match(sent,/10题对6题/);assert.match(sent,/accuracy/);
  for(const table of ['steward_settings','steward_memories','steward_runs']) assert.ok(!JSON.stringify(f.db.prepare(`SELECT * FROM ${table}`).all()).includes(m.cfg.apiKey));
});
test('失败计入自动2次上限，不隐藏重试；手动额外调用单独计数',async t=>{
  const f=fixture(t),m=await model(t,()=>{throw new Error('fake upstream secret');});grant(f,m);
  const a=await f.service.analyze(1,true,'变化',day);assert.equal(a.state,'failed');assert.ok(!a.error.includes(m.cfg.apiKey));
  await f.service.analyze(1,true,'每日回顾',day+1);
  await assert.rejects(f.service.analyze(1,true,'变化',day+2),/2 次/);assert.equal(m.requests.length,2);
  await f.service.analyze(1,false,'手动回顾',day+3);assert.equal(m.requests.length,3);
  assert.equal(f.service.view(1,day).automaticUsed,2);assert.equal(f.service.view(1,day).manualUsed,1);
  await f.service.analyze(1,true,'每日回顾',day+86400000);assert.equal(f.service.view(1,day+86400000).automaticUsed,1);
});
test('变化合并、AI输出不会触发自身再分析、每天回顾不重播',async t=>{
  const f=fixture(t),m=await model(t);grant(f,m);
  await f.service.tick(day);await f.service.tick(day+119000);assert.equal(m.requests.length,0);
  await f.service.tick(day+120001);assert.equal(m.requests.length,1);
  await f.service.tick(day+300000);assert.equal(m.requests.length,1);
  const r=f.store.get(f.record.id);f.store.update(r.id,r.version,{note:'又一次练习正确率提高到70%'});
  await f.service.tick(day+310000);await f.service.tick(day+429000);assert.equal(m.requests.length,1);
  await f.service.tick(day+430001);assert.equal(m.requests.length,2);
  await f.service.tick(day+15*3600000);assert.equal(m.requests.length,2);
});
test('单独每日回顾，无变化也检查结果；服务重启必须重新授权，不补跑',async t=>{
  const f=fixture(t),m=await model(t);grant(f,m,day,{dailyHour:9});
  await f.service.tick(day);assert.equal(m.requests.length,1);
  await f.service.tick(day+130000);assert.equal(m.requests.length,1);
  f.service.stopAll();const restarted=new StewardService(f.db,f.store,f.adapter);
  assert.equal(restarted.view(1,day).settings.enabled,true);assert.equal(restarted.view(1,day).authorized,false);
  await restarted.tick(day+86400000);assert.equal(m.requests.length,1);restarted.stopAll();
});
test('引用逐字核验、参考资料人物不能进入个人档案、非法任务整体拒绝',async t=>{
  const evidence=[{id:'ref',text:'He has trouble understanding long sentences.',personal:false,label:'教材'}];
  const value=output({evidence});assert.throws(()=>validateStewardOutput(value,evidence,day),/参考资料/);
  value.memories=[];value.suggestions[0].citations[0].quote='FABRICATED';assert.throws(()=>validateStewardOutput(value,evidence,day),/引用/);
  const f=fixture(t),m=await model(t,ctx=>{const v=output(ctx);v.suggestions[0].taskKey='other_project';return v;});grant(f,m);
  const run=await f.service.analyze(1,false,'手动回顾',day);assert.equal(run.state,'failed');assert.match(run.error,/不存在/);assert.equal(f.applied(),0);
});
test('用户档案纠正保留历史，下次读纠正；报告与并发编辑不覆盖',async t=>{
  const f=fixture(t),m=await model(t);grant(f,m);await f.service.analyze(1,false,'手动回顾',day);
  const memory=f.service.view(1,day).memories[0];f.service.correct(1,{id:memory.id,version:memory.version,text:'我更适合晚间分段练习',kind:'preference'});
  assert.throws(()=>f.service.correct(1,{id:memory.id,version:memory.version,text:'旧版编辑',kind:'fact'}),/已变化/);
  const updated=f.service.view(1,day).memories[0];assert.equal(updated.history.length,1);assert.equal(updated.confirmed,true);assert.deepEqual(updated.citations,[]);assert.equal(updated.history[0].citations.length,1);
  await f.service.analyze(1,false,'手动回顾',day+1);assert.match(JSON.stringify(m.requests[1].ctx.evidence.filter(s=>s.id.startsWith('m_'))),/晚间分段/);
  assert.equal(f.service.view(1,day).memories.filter(m=>m.confirmed)[0].text,'我更适合晚间分段练习');
});
test('确认才保存同一计划草稿、响应重试幂等、保护与过期依据',async t=>{
  const f=fixture(t),m=await model(t);grant(f,m);const run=await f.service.analyze(1,false,'手动回顾',day);
  const input={runId:run.id,suggestionId:run.suggestions[0].id,steps:'先分类再听写',minutes:20};
  assert.throws(()=>f.service.draft(1,input),/确认/);assert.equal(f.applied(),0);
  f.service.draft(1,{...input,confirmed:true});assert.equal(f.applied(),1);
  f.service.draft(1,{...input,confirmed:true});assert.equal(f.applied(),1);
  const run2=await f.service.analyze(1,false,'手动回顾',day+1);f.changePlan();
  assert.throws(()=>f.service.draft(1,{...input,runId:run2.id,suggestionId:run2.suggestions[0].id,confirmed:true}),/已变化/);
});
test('关闭时中断付费请求，不保存新结论；再授权也不能接收旧请求',async t=>{
  const f=fixture(t);let entered;const pending=new Promise(resolve=>entered=resolve);
  const m=await model(t,async()=>{entered();return null;});grant(f,m);
  const work=f.service.analyze(1,true,'变化',day);await pending;
  f.service.disable(1);const run=await work;assert.equal(run.state,'interrupted');assert.match(run.error,/已中断/);assert.equal(f.service.view(1,day).authorized,false);assert.equal(f.service.view(1,day).memories.length,0);
});
test('中途记录变化拒绝保存旧推测；JSON错误不泄露模型原文',async t=>{
  const f=fixture(t),m=await model(t,ctx=>{const r=f.store.get(f.record.id);f.store.update(r.id,r.version,{note:'用户刚刚修正记录'});return output(ctx);});grant(f,m);
  const run=await f.service.analyze(1,false,'手动回顾',day);assert.equal(run.state,'failed');assert.match(run.error,/已变化/);assert.equal(f.service.view(1,day).memories.length,0);
  const m2=await model(t,()=>'{"SECRET_KEY_FROM_PROVIDER": invalid');grant(f,m2);
  const bad=await f.service.analyze(1,false,'手动回顾',day+1);assert.equal(bad.state,'failed');assert.ok(!bad.error.includes('SECRET_KEY'));
});
test('私人搜索每次需明确确认，拒绝未授权与敏感密钥查询',async t=>{
  const f=fixture(t),m=await model(t);
  await assert.rejects(f.service.search(1,{query:'四级练习',confirmed:true}),/确认/);
  grant(f,m);await assert.rejects(f.service.search(1,{query:'四级练习',confirmed:false}),/确认/);
  await assert.rejects(f.service.search(1,{query:'sk-PRIVATE',confirmed:true}),/密钥/);
  assert.equal(m.requests.length,0);
});
test('拒绝理由进入下一轮原文反馈；删除经历清除其派生原文与推测',async t=>{
  const f=fixture(t),m=await model(t);grant(f,m);const run=await f.service.analyze(1,false,'手动回顾',day);
  f.service.decline(1,{runId:run.id,suggestionId:run.suggestions[0].id,reason:'我下午没有时间，建议改为晚上。'});
  await f.service.analyze(1,false,'手动回顾',day+1);assert.match(JSON.stringify(m.requests[1].ctx.evidence),/下午没有时间/);
  const current=f.store.get(f.record.id);f.store.delete(current.id,current.version);
  const view=f.service.view(1,day);assert.equal(view.memories.length,0);
  assert.ok(!JSON.stringify(view.runs).includes('今天漏听了两个行星'));
  assert.equal(view.runs[0].state,'interrupted');
});
test('超预算原文尾部的变化也使旧建议过期，不发送未授权或超额内容',async t=>{
  const f=fixture(t),m=await model(t);
  f.db.prepare('UPDATE principles SET note=? WHERE id=1').run('a'.repeat(6000)+'OLD_TAIL');
  grant(f,m);const run=await f.service.analyze(1,false,'手动回顾',day);
  assert.equal(run.state,'complete');assert.ok(!JSON.stringify(m.requests[0].ctx.evidence).includes('OLD_TAIL'));
  f.db.prepare('UPDATE principles SET note=? WHERE id=1').run('a'.repeat(6000)+'NEW_TAIL');
  assert.notEqual(f.service.view(1,day).currentFingerprint,run.fingerprint);
  assert.throws(()=>f.service.draft(1,{runId:run.id,suggestionId:run.suggestions[0].id,confirmed:true,steps:'不得覆盖',minutes:20}),/已变化/);
});
