// Isolated desktop QA; fake local model only, bounded to 15 minutes.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, openSync, writeFileSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { ExperienceStore } from '../server/experience-store.ts';
import { addDays, todayDay } from '../src/lib/project-plan.ts';
const root=mkdtempSync(join(tmpdir(),'life-os-steward-qa-'));
const out=resolve('.impeccable/review/steward');mkdirSync(out,{recursive:true});
process.env.LIFE_OS_DB_PATH=join(root,'qa.db');
const d=await import('../server/db.ts');const plans=await import('../server/plans.ts');
const id=d.insertProject({title:'英语四级 · 隔离验收',objective:'通过四级考试，重点提高数字比较听力',dueAt:null});
const profile={goal:'四级通过',baseline:'数字比较听力10题对6题',startDay:todayDay(),deadline:addDays(todayDay(),60),globalMinutes:120,projectMinutes:90,weekdays:[0,1,2,3,4,5,6]};
const task={key:'listen',title:'数字比较听力练习',stage:'听力专项',minutes:30,weight:70,why:'针对实际错误复测',steps:'听一遍并记录正确率',criterion:'同类型10题，记录错误类型',dependencies:[],resources:[],status:'todo',protected:false,source:'ai',slots:[]};
let draft=plans.manualDraft(id,profile);draft=plans.previewPlan(id,profile,[task,{...task,key:'review',title:'复测与错题复盘',weight:50}],draft.fingerprint);plans.activatePlan(id,draft.token,true);
const store=new ExperienceStore(d.db,join(root,'experience-files'));
const record=store.create({title:'数字比较听力复盘',day:todayDay(),projectId:id,note:'实际练习20分钟，10题对6题。两个行星的距离和单位容易混淆。我更愿意先分类比较表达，再分段听写。'});
d.db.close();
const requests=[];const children=[];let shutting=false;let nextMode='normal';
const model=createServer(async(req,res)=>{
  try{
    const chunks=[];for await(const c of req)chunks.push(c);
    if(req.url==='/qa/mode') {
      const mode=JSON.parse(Buffer.concat(chunks)).mode;
      if(!['normal','delay','fail'].includes(mode))throw new Error('Invalid QA mode');
      nextMode=mode;res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({mode}));return;
    }
    const body=JSON.parse(Buffer.concat(chunks));const ctx=JSON.parse(body.messages[1].content);requests.push(ctx);
    writeFileSync(join(out,'requests.json'),JSON.stringify(requests,null,2));
    const mode=nextMode;nextMode='normal';
    if(mode==='delay')await new Promise(resolve=>setTimeout(resolve,5000));
    if(mode==='fail'){res.writeHead(500);res.end('QA simulated provider failure');return;}
    const e=ctx.evidence.find(e=>e.id.startsWith('e_')&&e.personal)||ctx.evidence[0];
    const citations=[{id:e.id,quote:e.text.slice(0,80)}];
    const t=ctx.plan?.tasks.find(t=>!t.protected&&t.status==='todo');
    const value={summary:'这次记录的难点是距离与单位比较，不是笼统的听力不足。先分项记录两个对象，再通过同类题的实际正确率核实变化。',questions:['下一次复测中，数字、单位和比较方向分别错了几题？'],memories:[{kind:'preference',text:'你提到更愿意先分类比较表达，再分段听写；需要与你核实。',citations}],suggestions:[{issue:'两个对象的数字与单位容易混淆',explanation:'根据这次描述，可能需要把比较对象分开记录；尚不能断言具体原因。',change:'先分类 while / whereas 等比较表达，再分项记录数字、单位和比较方向。',verify:'同类型10题记录准确率与三类错误数量，和本次6/10比较。',citations,...(t?{taskKey:t.key,minutes:25,steps:'5分钟：分类比较表达\n15分钟：分项听写数字、单位与比较方向\n5分钟：记录10题结果与错误类型'}:{})}]};
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(value)}}]}));
  }catch{res.writeHead(500);res.end('QA mock failed');}
});
await new Promise((done,reject)=>{model.once('error',reject);model.listen(8809,'127.0.0.1',done);});
function child(args,env,log){const fd=openSync(join(out,log),'a',0o600);const p=spawn(process.execPath,args,{env:{...process.env,...env},stdio:['ignore',fd,fd]});closeSync(fd);children.push(p);p.once('error',stop);return p;}
function stop(){if(shutting)return;shutting=true;for(const p of children)p.kill('SIGTERM');model.closeAllConnections();model.close();setTimeout(()=>{for(const p of children)if(p.exitCode===null)p.kill('SIGKILL');process.exit(0);},1200);}
process.once('SIGINT',stop);process.once('SIGTERM',stop);setTimeout(stop,15*60_000);
child(['server/index.ts'],{PORT:'8808'},'server.log');
let healthy=false;for(let i=0;i<80;i++){try{healthy=(await fetch('http://127.0.0.1:8808/api/health',{signal:AbortSignal.timeout(1000)})).ok;}catch{}if(healthy)break;await new Promise(r=>setTimeout(r,100));}
if(!healthy){stop();throw new Error('QA backend did not start; see server.log');}
child(['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5188','--strictPort'],{LIFE_OS_API_TARGET:'http://127.0.0.1:8808'},'vite.log');
const cfg={baseURL:'http://127.0.0.1:8809/v1',apiKey:'QA_ONLY_NOT_REAL_KEY',model:'qa-mock'};
writeFileSync(join(out,'fixture.json'),JSON.stringify({root,projectId:id,recordId:record.id,cfg,url:`http://127.0.0.1:5188/#experiences/steward?projectId=${id}`,pids:[process.pid,...children.map(p=>p.pid)]},null,2),{mode:0o600});
console.log(`QA ONLY, auto-stop 15min: http://127.0.0.1:5188/#experiences/steward?projectId=${id}`);
