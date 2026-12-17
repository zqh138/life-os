/** 隔离浏览器验收沙盒：只写临时数据库，模拟模型，10分钟后自动停止。 */
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root=mkdtempSync(join(tmpdir(),'life-os-ui-qa-'))
const project=resolve(fileURLToPath(new URL('..',import.meta.url)))
let apiBase=''
const mock=createServer(async(req,res)=>{
  let text='';for await(const b of req)text+=b
  const body=JSON.parse(text),last=body.messages.at(-1)
  if(body.stream){
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    const delta=last.role==='tool' ? {content:'执行结果已核验。'} : {tool_calls:[{index:0,id:'qa-call',function:{name:'add_action',arguments:JSON.stringify({title:last.content.includes('失败') ? '':'隔离测试行动'})}}]}
    res.end(`data: ${JSON.stringify({choices:[{delta}]})}\n\ndata: [DONE]\n\n`);return
  }
  const system=body.messages[0].content
  let data
  if(system.includes('行为倾向分析师')){
    const state=await (await fetch(apiBase+'/api/state')).json()
    const p=state.principles.find((p)=>p.lifecycleStatus==='formal'),d=state.decisions[0]
    data={axes:{E:40,S:35,T:45,J:40},summary:'隔离测试：以用户自述为起点，结合可逆决策观察行为倾向。',confidence:60,sourceEvidence:[{kind:'principle',id:p.id,quote:p.title,reason:'先遵循已有规则'},{kind:'decision',id:d.id,quote:d.question,reason:'实际记录有尝试行为'}],principleChanges:['遇到不确定先做小实验'],decisionChanges:['写下预期后尝试一次'],recommendations:[{kind:'principle',title:'先做小实验',detail:'遇到不确定，先进行低成本尝试，再观察结果。',evidence:[p.title],reviewDays:14},{kind:'decision',title:'尝试一次公开表达',detail:'在低风险会议提出一个观点，记录反馈。',evidence:[d.question],reviewDays:14}]}
  }else if(system.includes('个人决策参谋')){
    const user=JSON.parse(last.content)
    data={matched:user.我的原则库.slice(0,1).map((p)=>({id:p.id,why:'适用于可逆尝试'})),suggested:[],tension:'',missing:''}
  }else{
    const user=JSON.parse(last.content)
    data=user.补充事实?.length ? {status:'advice',questions:[],advice:'目标和成本已补充，建议先做一次可逆尝试。'} : {status:'clarify',questions:['你想达成什么目标？','最多能投入多少时间？'],advice:''}
  }
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(data)}}]}))
})
await new Promise((r)=>mock.listen(0,'127.0.0.1',r))
const reservation=createServer();await new Promise((r)=>reservation.listen(0,'127.0.0.1',r))
const apiPort=reservation.address().port;await new Promise((r)=>reservation.close(r))
apiBase=`http://127.0.0.1:${apiPort}`
const apiChild=spawn(process.execPath,['server/index.ts'],{cwd:project,env:{...process.env,PORT:String(apiPort),LIFE_OS_DB_PATH:join(root,'qa.db')},stdio:'ignore'})
const dist=join(project,'dist')
const web=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://127.0.0.1')
    if(url.pathname.startsWith('/api/')){
      let body='';for await(const b of req)body+=b
      const upstream=await fetch(apiBase+req.url,{method:req.method,headers:{'Content-Type':'application/json'},body:req.method==='POST' ? body:undefined,signal:AbortSignal.timeout(30000)})
      res.writeHead(upstream.status,{'Content-Type':upstream.headers.get('content-type') || 'application/json'})
      for await(const b of upstream.body)res.write(b)
      res.end();return
    }
    const target=resolve(dist,'.'+decodeURIComponent(url.pathname))
    if(!target.startsWith(dist+'/') && target!==dist)throw new Error('无效路径')
    const file=existsSync(target) && extname(target) ? target:join(dist,'index.html')
    const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml'}[extname(file)] || 'application/octet-stream'
    res.writeHead(200,{'Content-Type':mime});res.end(readFileSync(file))
  }catch(e){if(!res.headersSent)res.writeHead(500);res.end(String(e))}
})
await new Promise((r)=>web.listen(0,'127.0.0.1',r))
let closing=false
async function close(){if(closing)return;closing=true;if(apiChild.exitCode===null && apiChild.signalCode===null){apiChild.kill('SIGTERM');await new Promise((r)=>apiChild.once('exit',r))}web.closeAllConnections();mock.closeAllConnections();await Promise.all([new Promise((r)=>web.close(r)),new Promise((r)=>mock.close(r))]);rmSync(root,{recursive:true,force:true});process.exit(0)}
setTimeout(()=>void close(),10*60*1000)
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>void close())
const deadline=Date.now()+10000
while(true){try{if((await fetch(apiBase+'/api/health')).ok)break}catch{}if(Date.now()>deadline){await close();break}await new Promise((r)=>setTimeout(r,100))}
for(const status of ['experiment','archived'])await fetch(apiBase+'/api/write',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'principle.add',title:`QA-${status}`,lifecycleStatus:status})})
for(const op of [{kind:'decision.add',question:'是否换工作',category:'工作',principleIds:[],pros:[],cons:[],conclusion:'做',reason:'先做可逆尝试'},{kind:'mbti.self_report',mbtiType:'INFP',note:'隔离页面测试'}])await fetch(apiBase+'/api/write',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(op)})
console.log(JSON.stringify({pid:process.pid,url:`http://127.0.0.1:${web.address().port}`,apiBase,mockBase:`http://127.0.0.1:${mock.address().port}/v1`,database:join(root,'qa.db'),stopAfter:'10分钟'}))
