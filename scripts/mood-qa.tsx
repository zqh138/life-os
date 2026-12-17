/** Development-only fixture. Never imported by the application or production bundle. */
import { createRoot } from 'react-dom/client'
import MoodTracker from '../src/pages/MoodTracker'
import { dayStr } from '../src/db'
import '../src/index.css'

const now = Date.now(), day = dayStr(now)
const fixture = {
  counts: {principles:0,decisions:1,projects:1,actions:2,actionsTodo:1,checkins:2,messages:0},
  principles:[], decisions:[{id:1,question:'模拟：先休息再读书',category:'学习',conclusion:'做',reason:'模拟：保留精力',createdAt:now}],
  projects:[{id:1,title:'模拟学习项目',status:'active'}],
  actions:[{id:1,title:'模拟：读一页英语',status:'todo',today:true,priority:2,minutes:10,energy:'低',context:'任意',projectId:1,dependsOnIds:[],createdAt:now}, {id:2,title:'模拟：散步',status:'done',minutes:10,energy:'低',doneAt:now,createdAt:now}],
  checkins:[{day,mood:4,energy:2,note:'模拟：疲惫但踏实',createdAt:now},{day:dayStr(now-86400000),mood:3,energy:3,createdAt:now-86400000}],
  portraits:[], mbtiSnapshots:[], mbtiSelfReports:[{mbtiType:'INFP',note:'模拟自述',createdAt:now}],
  principleExceptions:[],attachments:[],lifeTree:null,planner:{metas:[],plans:[],drafts:[],resources:[],budget:null},
}
const qa = {calls:[] as unknown[],writes:[] as Record<string, unknown>[],errorNext:false,invalidNext:false,failPortrait:false,delay:0,fixture,nav:''}
Object.assign(window, {moodQA:qa})
const originalGet = Storage.prototype.getItem
Storage.prototype.getItem = function(key) {
  if(key === 'life-os-ai-config') return JSON.stringify({baseURL:'https://mock.invalid',apiKey:'MOCK_NOT_A_KEY',model:'fixture'})
  return originalGet.call(this,key)
}
window.fetch = async (input, init) => {
  const url=String(input)
  if (url === '/api/state') return Response.json(fixture)
  if (url === '/api/write') {
    const op=JSON.parse(String(init?.body)); qa.writes.push(op)
    if(op.kind === 'checkin.upsert') fixture.checkins[0]={...op,createdAt:now}
    else if(op.kind === 'portrait.save') {
      if(qa.failPortrait) return Response.json({error:'模拟画像保存失败'},{status:500})
      Object.assign(fixture,{portraits:[{...op,createdAt:now}]})
    } else throw new Error('Unsupported mock write')
    return Response.json({ok:true})
  }
  if(url === '/api/llm') {
    const body=JSON.parse(String(init?.body)); qa.calls.push(body)
    if(qa.delay) await new Promise<void>((resolve,reject)=>{
      const timer=window.setTimeout(resolve,qa.delay)
      init?.signal?.addEventListener('abort',()=>{window.clearTimeout(timer);reject(new DOMException('Abort','AbortError'))},{once:true})
    })
    if(qa.errorNext) {qa.errorNext=false;return Response.json({error:'模拟服务断开，可重试'},{status:503})}
    if(body.system.includes('questions')) return Response.json({content:JSON.stringify({questions:['模拟：今天最占心的一件事？','模拟：身体有什么感觉？','模拟：什么让你放松？']})})
    if(body.system.includes('summary') && !body.system.includes('zodiac')) return Response.json({content:JSON.stringify({mood:4,energy:2,summary:'模拟三问建议'})})
    const payload=JSON.parse(body.user), last=payload.conversation.at(-1).text
    const number=Number(last.match(/编号(\d+)/)?.[1] ?? 12)
    const output={reply:'模拟回应：累与踏实可以一起存在，给自己留一点余量。',mood:4,energy:2,summary:'模拟：疲惫但踏实',zodiac:{number,evaluation:'模拟：你允许自己休息，同时做出选择。',reason:'模拟：本轮描述中你说有点累，但做出决定后踏实，体现了张弛有度。',sources:['conversation','decision:1']}}
    if(qa.invalidNext) {qa.invalidNext=false;output.zodiac.sources=['decision:999']}
    return Response.json({content:JSON.stringify(output)})
  }
  throw new Error(`Fixture blocked network request: ${url}`)
}
createRoot(document.getElementById('root')!).render(<main style={{maxWidth:1280,margin:'0 auto',padding:'24px'}}><MoodTracker onNav={page=>{qa.nav=page}} /></main>)
