import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('真实HTTP：审批≠执行、会话隔离、AI追问、备份预览与恢复', {timeout:45000},async(t)=>{
  const root=mkdtempSync(join(tmpdir(),'life-os-api-test-'))
  const calls=[]
  const mock=createServer(async(req,res)=>{
    let text='';for await(const chunk of req) text+=chunk
    const body=JSON.parse(text);calls.push(body)
    const last=body.messages.at(-1)
    if (body.stream) {
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      const fail=last.content?.includes('模拟写入失败')
      const delta=last.role==='tool' ? {content:'已读取执行结果'} : last.content?.includes('写入') ? {tool_calls:[{index:0,id:'test-call',function:{name:'add_action',arguments:JSON.stringify({title:fail ? '':'测试行动',minutes:15})}}]} : {content:'会话已核验'}
      res.end(`data: ${JSON.stringify({choices:[{delta}]})}\n\ndata: [DONE]\n\n`)
    } else {
      res.writeHead(200,{'Content-Type':'application/json'})
      const user=JSON.parse(last.content)
      const content=user.补充事实?.length ? {status:'advice',questions:[],advice:'已有目标与成本，先做可逆尝试。'} : {status:'clarify',questions:['换工作的主要目标是什么？','能承担多长时间的收入空档？'],advice:''}
      res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(content)}}]}))
    }
  })
  await new Promise((r)=>mock.listen(0,'127.0.0.1',r))
  const apiPortServer=createServer();await new Promise((r)=>apiPortServer.listen(0,'127.0.0.1',r))
  const port=apiPortServer.address().port;await new Promise((r)=>apiPortServer.close(r))
  const child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:String(port),LIFE_OS_DB_PATH:join(root,'test.db')},stdio:['ignore','pipe','pipe']})
  let output='';child.stdout.on('data',(b)=>{output=(output+b).slice(-8000)});child.stderr.on('data',(b)=>{output=(output+b).slice(-8000)})
  const limit=setTimeout(()=>child.kill('SIGKILL'),43000)
  t.after(async()=>{clearTimeout(limit);child.kill('SIGTERM');await new Promise((r)=>{if(child.exitCode!==null || child.signalCode!==null)r();else child.once('exit',r)});await new Promise((r)=>mock.close(r));rmSync(root,{recursive:true,force:true})})
  const base=`http://127.0.0.1:${port}`
  const ai={baseURL:`http://127.0.0.1:${mock.address().port}/v1`,apiKey:'mock-only-not-real-key',model:'mock'}
  const api=async(path,body)=>{
    const res=await fetch(base+path,{method:body ? 'POST':'GET',headers:body ? {'Content-Type':'application/json'}:undefined,body:body ? JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000)})
    return {status:res.status,data:await res.json()}
  }
  const deadline=Date.now()+10000
  while(true){try{if((await api('/api/health')).status===200)break}catch{}if(Date.now()>deadline)throw new Error(output);await new Promise((r)=>setTimeout(r,100))}
  const initial=(await api('/api/state')).data
  assert.ok(initial.principles.length)
  const chat=async(text,sessionId,approve)=>{
    const response=await fetch(base+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,sessionId,ai}),signal:AbortSignal.timeout(12000)})
    const events=[];let buffer=''
    for await(const bytes of response.body){
      buffer+=new TextDecoder().decode(bytes)
      let index
      while((index=buffer.indexOf('\n\n'))!==-1){
        const raw=buffer.slice(0,index);buffer=buffer.slice(index+2)
        if(!raw.startsWith('data: '))continue
        const e=JSON.parse(raw.slice(6));events.push(e)
        if(e.type==='confirm') assert.equal((await api('/api/chat/confirm',{id:e.id,approved:approve})).status,200)
      }
    }
    return events
  }
  const bad=await chat('模拟写入失败','failure',true)
  assert.ok(bad.some((e)=>e.type==='confirm-result' && e.approved))
  assert.ok(bad.some((e)=>e.type==='tool' && e.callId==='test-call' && !e.ok))
  assert.equal((await api('/api/state')).data.actions.length,initial.actions.length)
  const good=await chat('模拟写入成功','success',true)
  assert.ok(good.some((e)=>e.type==='tool' && e.callId==='test-call' && e.ok))
  assert.equal((await api('/api/state')).data.actions.length,initial.actions.length+1)
  await chat('唯一旧事实：红色气球','old-session',false)
  await chat('新对话问题','new-session',false)
  assert.ok(!calls.at(-1).messages.some((m)=>m.content?.includes('红色气球')))
  const clarify=await api('/api/llm',{system:'仅JSON结构化决策',user:JSON.stringify({问题:'是否换工作',补充事实:[]}),ai})
  assert.equal(JSON.parse(clarify.data.content).status,'clarify')
  const advice=await api('/api/llm',{system:'仅JSON结构化决策',user:JSON.stringify({问题:'是否换工作',补充事实:[{question:'成本？',answer:'有半年储备'}]}),ai})
  assert.equal(JSON.parse(advice.data.content).status,'advice')
  const backup=(await api('/api/backups',{})).data.item
  const before=(await api('/api/state')).data.counts
  const p=(await api('/api/backups/preview',{id:backup.id})).data
  assert.deepEqual((await api('/api/state')).data.counts,before)
  assert.equal((await api('/api/backups/restore',{token:p.token,confirmed:false})).status,400)
  await api('/api/write',{kind:'action.add',title:'只存在于隔离测试的新记录'})
  assert.equal((await api('/api/backups/restore',{token:p.token,confirmed:true})).status,400)
  const fresh=(await api('/api/backups/preview',{id:backup.id})).data
  const restored=await api('/api/backups/restore',{token:fresh.token,confirmed:true})
  assert.equal(restored.status,200)
  assert.ok(restored.data.safetyBackupId)
  assert.deepEqual((await api('/api/state')).data.counts,before)
  assert.equal((await api('/api/backups/preview',{id:'../test.db'})).status,400)
  assert.equal((await api('/api/backups/restore',{token:fresh.token,confirmed:true})).status,400)
})
