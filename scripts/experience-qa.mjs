// Bounded, isolated visual QA. Never opens the user's DB or uses a real API key.
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdirSync, openSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ExperienceStore } from '../server/experience-store.ts'
import { ExperienceJobs } from '../server/experience-ai.ts'
import { documents, mockReport } from './experience-fixtures.mjs'
import { reviewFixture } from './experience-review-fixture.mjs'

const root=resolve('.impeccable/review/experience-review-qa');mkdirSync(root,{recursive:true,mode:0o700})
const children=[];let shutting=false
const mock=createServer(async(req,res)=>{
  const parts=[];for await(const part of req)parts.push(part)
  let result
  if(req.url.endsWith('/audio/transcriptions'))result={text:'长句后半段经常漏听。',segments:[{start:0,end:1,text:'长句后半段经常漏听。'}]}
  else {const body=JSON.parse(Buffer.concat(parts));const user=body.messages[1].content
    let content
    if(Array.isArray(user))content='QA ONLY：今天练了两段听力，长句后半段经常漏听。'
    else {
      const {sources}=JSON.parse(user);const report=mockReport(sources)
      const pdf=sources.find(s=>s.label.includes('.pdf')&&s.label.includes('第 2 页'))
      const audio=sources.find(s=>s.label.includes('.wav'))
      if(pdf&&audio){report.findings[0].citations=[{sourceId:audio.id,quote:audio.text},{sourceId:pdf.id,quote:'He has trouble understanding long sentences.'}];report.findings[0].detail='复盘录音提到长句漏听；试题原句只是训练材料，不是用户能力证据。建议通过分段练习进一步核实。'}
      const review=reviewFixture(sources)
      report.review=review.review
      report.review.suggestions.push({ ...structuredClone(review.review.suggestions[0]), title:'隔天复测一次，再比较实际变化' })
      report.warnings.push(...review.warnings)
      content=JSON.stringify(report)
    }result={choices:[{message:{content}}]}
  }
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(result))
})
await new Promise((done,reject)=>{mock.once('error',reject);mock.listen(8799,'127.0.0.1',done)})
const cfg={baseURL:'http://127.0.0.1:8799/v1',apiKey:'QA_ONLY_NOT_A_REAL_KEY',model:'qa-mock'}
function child(args,env,log){const fd=openSync(join(root,log),'a',0o600);const process=spawn(globalThis.process.execPath,args,{env:{...globalThis.process.env,...env},stdio:['ignore',fd,fd]});children.push(process);return process}
const stop=()=>{if(shutting)return;shutting=true;for(const process of children)process.kill('SIGTERM');mock.closeAllConnections();mock.close();setTimeout(()=>{for(const process of children)if(process.exitCode===null)process.kill('SIGKILL');globalThis.process.exit(0)},1200).unref()}
globalThis.process.once('SIGINT',stop);globalThis.process.once('SIGTERM',stop);setTimeout(stop,15*60_000)
const dbPath=join(root,'qa.db');child(['server/index.ts'],{LIFE_OS_DB_PATH:dbPath,PORT:'8798'},'server.log')
let health=false;for(let i=0;i<60;i++){try{health=(await fetch('http://127.0.0.1:8798/api/health')).ok}catch{}if(health)break;await new Promise(r=>setTimeout(r,100))}
if(!health){stop();throw new Error('QA backend did not start; see server.log')}
const db=new DatabaseSync(dbPath);const store=new ExperienceStore(db,join(root,'experience-files'))
let record=store.all().find(r=>r.title==='四级听力复盘')
if(!record){const files=documents(root);record=store.create({title:'四级听力复盘',day:'2026-10-10',note:'今天练了两段听力，长句后半段经常漏听。'})
  record=store.attach(record.id,record.version,['笔记.heic','练习.pdf','复盘.wav'].map(name=>({name,bytes:files[name],personal:name==='复盘.wav'})))
  const jobs=new ExperienceJobs(store);jobs.start(record.id,record.version,{text:cfg,vision:cfg,audio:cfg},{scope:'current',selectedIds:[],web:false,topic:''})
  const end=Date.now()+15000;while(jobs.busy&&Date.now()<end)await new Promise(r=>setTimeout(r,30));record=store.get(record.id)
  if(record.status!=='complete'){jobs.stopAll();stop();throw new Error(`QA fixture failed: ${record.error??record.status}`)}
}
db.close();writeFileSync(join(root,'fixture.json'),JSON.stringify({recordId:record.id,cfg,url:`http://127.0.0.1:5178/#experience/${record.id}`},null,2),{mode:0o600})
child(['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5178','--strictPort'],{LIFE_OS_API_TARGET:'http://127.0.0.1:8798'},'vite.log')
console.log(`QA ONLY, auto-stop 15 minutes: http://127.0.0.1:5178/#experience/${record.id}`)
