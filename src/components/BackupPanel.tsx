import { useEffect, useState } from 'react'
import { refreshState } from '../api'
import { fmtTime } from '../db'

interface Item {id:string;kind:'daily'|'weekly'|'manual'|'safety';createdAt:number;bytes:number}
interface Preview {token:string;id:string;expiresAt:number;backupCounts:Record<string,number>;currentCounts:Record<string,number>;warnings?:string[]}
const KIND = {daily:'日备份',weekly:'周备份',manual:'手动备份',safety:'恢复前安全副本'}
const TABLE:Record<string,string> = {principles:'原则',decisions:'决策',projects:'项目',actions:'行动',checkins:'打卡',zodiac_portraits:'生肖画像',mbti_snapshots:'人格分析',mbti_self_reports:'人格自述',messages:'对话',tool_calls:'工具记录',principle_exceptions:'原则例外',attachments:'附件',life_tree:'人生大树'}
async function request<T>(path:string,body?:object):Promise<T> {
  const res = await fetch(path,{method:body ? 'POST':'GET',headers:body ? {'Content-Type':'application/json'} : undefined,body:body ? JSON.stringify(body):undefined,signal:AbortSignal.timeout(40_000)})
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data as T
}

export default function BackupPanel() {
  const [items,setItems] = useState<Item[]>([])
  const [directory,setDirectory] = useState('')
  const [preview,setPreview] = useState<Preview|null>(null)
  const [confirmed,setConfirmed] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [message,setMessage] = useState('')
  const [showAll,setShowAll] = useState(false)
  const load = async () => {
    const data = await request<{items:Item[];directory:string;lastError:string}>('/api/backups')
    setItems(data.items);setDirectory(data.directory)
    if (data.lastError) setError(`最近自动备份未成功：${data.lastError}`)
  }
  useEffect(()=>{
    let current=true
    void request<{items:Item[];directory:string;lastError:string}>('/api/backups').then((data)=>{
      if (!current) return
      setItems(data.items);setDirectory(data.directory)
      if (data.lastError) setError(`最近自动备份未成功：${data.lastError}`)
    }).catch((e:unknown)=>{if(current)setError(e instanceof Error ? e.message:String(e))})
    return ()=>{current=false}
  },[])
  const run = async (work:()=>Promise<void>) => {
    if (busy) return
    setBusy(true);setError('');setMessage('')
    try { await work() } catch(e) {setError(e instanceof Error ? e.message:String(e))} finally {setBusy(false)}
  }
  return <div className="card">
    <h3 className="card-title">本机数据备份</h3>
    <p className="card-hint">服务启动及运行期间每小时检查：每日／每周首次检查各留一份，保留最近 7 份日备份＋4 份周备份。手动与恢复前副本不会自动删除。</p>
    <p className="card-hint">保存 SQLite 快照（含大树、附件索引和对话），不包含外部素材文件、浏览器里的 AI 接口配置与 API Key。恢复此快照不会回滚经历库；经历记录页提供独立的「完整备份」，含原文件。同一磁盘不能防硬盘损坏。</p>
    {directory && <p className="card-hint" style={{overflowWrap:'anywhere'}}>位置：{directory}</p>}
    {error && <div className="err" role="alert">{error}</div>}
    {message && <div className="ok" role="status">{message}</div>}
    <div className="toolbar">
      <button className="btn btn-primary" disabled={busy} onClick={()=>void run(async()=>{await request('/api/backups',{});setPreview(null);await load();setMessage('新备份已保存并通过完整性检查。')})}>{busy ? '正在处理…':'立即备份'}</button>
      <button className="btn" disabled={busy} onClick={()=>void run(load)}>刷新列表</button>
    </div>
    {!items.length && <div className="empty">暂无可用备份，请先立即备份。</div>}
    <div style={{display:'grid',gap:8}}>{(showAll ? items:items.slice(0,6)).map((item)=><div key={item.id} className="pc-item" style={{display:'flex',flexWrap:'wrap',gap:12}}>
      <div style={{flex:'1 1 220px'}}><b>{KIND[item.kind]}</b><div className="p-meta">{fmtTime(item.createdAt)} · {Math.ceil(item.bytes/1024)} KB</div></div>
      <button className="btn btn-sm" disabled={busy} onClick={()=>void run(async()=>{setPreview(null);setConfirmed(false);setPreview(await request<Preview>('/api/backups/preview',{id:item.id}))})}>预览恢复</button>
    </div>)}</div>
    {items.length>6 && <button className="btn btn-sm" style={{marginTop:12}} onClick={()=>setShowAll(!showAll)}>{showAll ? '收起':'查看全部备份'}</button>}
    {preview && <div className="ai-box" style={{marginTop:18}}>
      <h4>恢复预览 · 尚未改动数据库</h4>
      {preview.warnings?.map(w=><p className="err" key={w}>{w}</p>)}
      <p className="card-hint" style={{overflowWrap:'anywhere'}}>备份：{preview.id}。确认有效至 {fmtTime(preview.expiresAt)}；任何新写入都会要求重新预览。</p>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(145px,1fr))',gap:8}}>{Object.entries(preview.backupCounts).map(([table,n])=><div className="pc-item" key={table}>{TABLE[table] || table}：{preview.currentCounts[table] ?? 0} → {n}</div>)}</div>
      <p className="card-hint" style={{marginTop:14}}>恢复会用选中备份替换当前全部记录；系统先保存当前数据的安全副本。结构不兼容、损坏或仍有对话／写入时会拒绝恢复。</p>
      <label className="pc-item"><input type="checkbox" checked={confirmed} disabled={busy} onChange={(e)=>setConfirmed(e.target.checked)} />我确认用此备份替换当前记录</label>
      <div className="toolbar" style={{marginTop:12}}>
        <button className="btn btn-danger-ghost" disabled={!confirmed || busy} onClick={()=>void run(async()=>{
          const result=await request<{safetyBackupId:string}>('/api/backups/restore',{token:preview.token,confirmed:true})
          setPreview(null);setConfirmed(false);await refreshState();await load();setMessage(`恢复完成。原数据安全副本：${result.safetyBackupId}。浏览器 AI 配置保持不变。`)
        })}>确认恢复</button>
        <button className="btn" disabled={busy} onClick={()=>{setPreview(null);setConfirmed(false)}}>取消</button>
      </div>
    </div>}
  </div>
}
