import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, Check, ChevronDown, Clock, FileText, LoaderCircle, Pencil, Search, ShieldCheck, X } from 'lucide-react';
import { refreshState, type ServerState } from '../api';
import type { ExperienceWebSource } from '../lib/experiences';
import { experienceModels, experienceRequest } from '../lib/experience-client';
import { stewardRequest, type StewardCitation, type StewardMemory, type StewardRun, type StewardScope, type StewardSuggestion, type StewardView } from '../lib/steward';
import './experience-steward.css';

const kindName = { fact: '事实', preference: '偏好', inference: '推测' };
const scopeEmpty: StewardScope = { experiences: false, actions: false, decisions: [], principles: [] };
const formatTime = (n: number) => new Date(n).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
function Evidence({ citations, run }: { citations: StewardCitation[]; run: StewardRun }) {
  return <div className="steward-evidence">{citations.map((c,i) => {
    const source = run.evidence.find(s => s.id === c.id);
    return <details key={`${c.id}-${i}`}><summary><FileText size={14}/>{source?.label ?? '历史来源'}<ChevronDown size={14}/></summary>
      <blockquote>{c.quote}</blockquote>{source?.recordId && <a href={`#experience/${source.recordId}`}>核对经历原文 <ArrowUpRight size={14}/></a>}
      {!source?.recordId && <p className="steward-muted">本次发送的原始记录快照；后续变更不会改写旧版依据。</p>}
    </details>;
  })}</div>;
}
function ResourceList({ sources }: { sources: ExperienceWebSource[] }) {
  return <div className="steward-resources">{sources.map(s => <a href={s.url} key={s.url} target="_blank" rel="noreferrer"><span>{s.title}</span><ArrowUpRight size={16}/><small>{s.mode === 'page' ? '网页内容已读取' : '仅搜索摘要'} · 费用 / 登录要求未核验 · {formatTime(s.fetchedAt)}</small></a>)}</div>;
}
export default function ExperienceSteward({ state }: { state: Pick<ServerState, 'projects'|'actions'|'decisions'|'principles'> }) {
  const projects = state.projects.filter(p => p.id && p.status !== 'archived');
  const [projectId,setProjectId] = useState(() => Number(new URLSearchParams(window.location.hash.split('?')[1]).get('projectId')) || projects.find(p => /四级/.test(p.title))?.id || projects[0]?.id || 0);
  const [view,setView] = useState<StewardView|null>(null);
  const [scope,setScope] = useState<StewardScope>(scopeEmpty);
  const [grantOpen,setGrantOpen] = useState(false);
  const [dailyHour,setDailyHour] = useState(20);
  const [publicSearch,setPublicSearch] = useState(false);
  const [confirm,setConfirm] = useState(false);
  const [busy,setBusy] = useState(false);
  const [stopping,setStopping] = useState(false);
  const cancelRequested = useRef(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [memoryEdit,setMemoryEdit] = useState<{ id?:string; version?:string; text:string; kind:StewardMemory['kind'] }|null>(null);
  const [adjust,setAdjust] = useState<{ run:StewardRun; suggestion:StewardSuggestion; title:string; steps:string; minutes:number }|null>(null);
  const [query,setQuery] = useState('');
  const [queryConfirm,setQueryConfirm] = useState(false);
  const [resources,setResources] = useState<{ sources:ExperienceWebSource[]; warnings:string[] }|null>(null);
  const [result,setResult] = useState('');
  const [recordId,setRecordId] = useState('');
  const [resultRecords,setResultRecords] = useState<{id:string;title:string}[]>([]);
  const [resultTotal,setResultTotal] = useState(0);
  const [runId,setRunId] = useState('');
  const adjustRef = useRef<HTMLElement>(null);
  const memoryRef = useRef<HTMLFormElement>(null);
  const editSuggestionId = adjust?.suggestion.id;
  const editMemoryId = memoryEdit ? memoryEdit.id ?? 'new' : '';
  useEffect(() => {
    if (!editSuggestionId) return;
    adjustRef.current?.scrollIntoView({ block:'center' });
    adjustRef.current?.querySelector('textarea')?.focus({preventScroll:true});
  },[editSuggestionId]);
  useEffect(() => {
    if (!editMemoryId) return;
    memoryRef.current?.scrollIntoView({ block:'center' });
    memoryRef.current?.querySelector('textarea')?.focus({preventScroll:true});
  },[editMemoryId]);
  const refresh = useCallback(async () => {
    if (!projectId) return;
    const v = await stewardRequest<StewardView>(`view?projectId=${projectId}`); setView(v);
  },[projectId]);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        if (!projectId) return;
        const v = await stewardRequest<StewardView>(`view?projectId=${projectId}`);
        if (live) setView(v);
      } catch(e) { if (live) setError(e instanceof Error ? e.message : '连接失败'); }
    };
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => { live = false; clearInterval(timer); };
  },[projectId]);
  useEffect(() => {
    let live = true;
    void experienceRequest<{ items: { id:string; title:string; projectId:number|null }[]; total:number }>(`?limit=200&projectId=${projectId}`).then(data => {
      if (live) { setResultRecords(data.items); setResultTotal(data.total); }
    }).catch(() => { if (live) setResultRecords([]); });
    return () => { live = false; };
  },[projectId,view?.settings?.scope.experiences]);
  const act = async (work:()=>Promise<void>) => {
    setBusy(true);setError('');setNotice('');
    try { await work(); await refresh(); }
    catch(e) { setError(e instanceof Error ? e.message : '操作失败，请重试'); }
    finally { setBusy(false); }
  };
  const project = projects.find(p => p.id === projectId);
  const selected = view?.runs.find(r => r.id === runId && r.state === 'complete') ?? view?.runs.find(r => r.state === 'complete');
  const stale = !!selected && selected.fingerprint !== view?.currentFingerprint;
  const unavailable = busy || stopping || !!view?.busy;
  const stop = async () => {
    cancelRequested.current = true;
    setStopping(true); setError('');
    try {
      await stewardRequest('disable',{projectId});
      await refresh();
      setNotice('已关闭并中断后台任务。历史档案保留在本机。');
    } catch(e) {
      setError(e instanceof Error ? e.message : '关闭失败，请重试');
    } finally { setStopping(false); }
  };
  const openGrant = () => {
    setScope(view?.settings?.scope ?? scopeEmpty);setDailyHour(view?.settings?.dailyHour ?? 20);setPublicSearch(view?.settings?.publicSearch ?? false);setConfirm(false);setGrantOpen(true);
  };
  const toggle = (group:'decisions'|'principles', id:number) => { setConfirm(false);setScope(s=>({...s,[group]:s[group].includes(id)?s[group].filter(n=>n!==id):[...s[group],id]})); };
  return <div className="steward">
    <header className="steward-heading"><div><h1>AI 管家</h1><p>从你的真实经历出发，把发现变成下一步，再用结果校正。</p></div>
      <label>关注的项目<select value={projectId} disabled={busy} onChange={e=>{setView(null); setError(''); setNotice(''); setGrantOpen(false); setAdjust(null); setMemoryEdit(null); setRunId(''); setResources(null); setResult(''); setRecordId(''); setConfirm(false); setResultRecords([]); setResultTotal(0); setProjectId(Number(e.target.value));}}><option value={0}>选择项目</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
    </header>
    {error && <div className="err" role="alert">{error}</div>}{notice && <div className="ok" role="status">{notice}</div>}
    {!project ? <section className="steward-empty"><BookOpen size={32}/><h2>先选择一个真实项目</h2><p>管家只读取你授权的范围。不会从所有私人记录里替你猜目标。</p><a className="btn" href="#actions">前往行动池建立项目 <ArrowUpRight size={16}/></a></section> : !view ? <div className="steward-info" role="status">{error ? '无法读取管家状态。请检查本机服务后重新选择项目。' : '正在读取本机授权与档案…'}</div> : <>
      <div className="steward-status-strip"><span><ShieldCheck size={17}/>{view?.settings?.enabled ? view.authorized ? '后台已授权' : '等待重新授权' : '自动分析未开启'}</span>
        <span>今日自动 {view?.automaticUsed ?? 0}/2 · 手动 {view?.manualUsed ?? 0} 次</span>
        <button className="btn" disabled={busy} onClick={openGrant}>资料范围与授权</button>
        {view?.settings?.enabled && <button className="btn" disabled={stopping} onClick={()=>void stop()}>{stopping ? '正在关闭…' : '关闭管家'}</button>}
        <button className="btn btn-primary" disabled={unavailable || !view?.authorized} onClick={()=>void act(async()=>{
          cancelRequested.current = false;
          const r = await stewardRequest<StewardRun>('analyze',{projectId});
          if (cancelRequested.current) return;
          if (r.state !== 'complete') throw new Error(r.error || '分析未完成');
          setRunId(r.id);
          setNotice('回顾已保存。建议尚未修改你的计划。');
        })}>{unavailable ? <LoaderCircle size={16} className="spin"/> : <Clock size={16}/>}手动回顾（额外一次）</button>
      </div>
      {grantOpen && <section className="steward-grant" aria-label="资料范围与授权"><div className="steward-section-head"><h2>你决定，管家能看哪些资料</h2><button className="btn" onClick={()=>setGrantOpen(false)}><X size={16}/>收起</button></div>
        <p>只围绕「{project.title}」。本项目目标始终纳入；选择的已解析原文、档案与记录会发送到文字 AI 云端。</p>
        <div className="steward-grant-grid"><fieldset><legend>项目资料</legend>
          <label><input type="checkbox" checked={scope.experiences} onChange={e=>{setConfirm(false);setScope(s=>({...s,experiences:e.target.checked}));}}/>本项目经历原文，包括后续新增记录</label>
          <label><input type="checkbox" checked={scope.actions} onChange={e=>{setConfirm(false);setScope(s=>({...s,actions:e.target.checked}));}}/>本项目行动、计划、实际用时与结果</label>
          <p>原件在本机；后台不额外转写录音或识别图片。待解析文件需回到原经历页面处理。</p></fieldset>
          <fieldset><legend>逐项选择决策</legend>{state.decisions.length ? state.decisions.map(d=>d.id && <label key={d.id}><input type="checkbox" checked={scope.decisions.includes(d.id)} onChange={()=>toggle('decisions',d.id!)}/>{d.question}</label>) : <p>还没有决策。</p>}</fieldset>
          <fieldset><legend>逐项选择原则</legend>{state.principles.length ? state.principles.map(p=>p.id && <label key={p.id}><input type="checkbox" checked={scope.principles.includes(p.id)} onChange={()=>toggle('principles',p.id!)}/>{p.title}</label>) : <p>还没有原则。</p>}</fieldset>
        </div>
        <div className="steward-controls"><label>每日回顾（北京时间）<select value={dailyHour} onChange={e=>{setConfirm(false);setDailyHour(Number(e.target.value));}}>{Array.from({length:24},(_,i)=><option key={i} value={i}>{String(i).padStart(2,'0')}:00</option>)}</select></label>
          <label><input type="checkbox" checked={publicSearch} onChange={e=>{setConfirm(false);setPublicSearch(e.target.checked);}}/>自动查找四级公开资料（不发送私人原文）</label></div>
        <p className="steward-muted">自动搜索固定主题：大学英语四级 免费 听力 阅读 练习。本机服务运行才会工作；停止则暂停，重启需要重新授权，不补跑历史日期。</p>
        <p className="steward-muted">每项目每天最多 2 次自动分析，失败计入；手动回顾另计。次数不是金额上限，文字模型及识别费用按你的服务商计费。</p>
        <p className="steward-muted">接口：{experienceModels().text.baseURL || '未配置'} · 模型：{experienceModels().text.model || '未配置'}。不会读取聊天或未选项目。</p>
        <label className="steward-consent"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>我确认上述范围可发送，并允许在本机服务运行期间后台调用 AI</label>
        <button className="btn btn-primary" disabled={!confirm || busy} onClick={()=>void act(async()=>{await stewardRequest('grant',{projectId,scope,dailyHour,publicSearch,confirmed:true,model:experienceModels().text});setGrantOpen(false);setNotice('授权已保存。关键变化合并两分钟后分析；可先手动回顾。');})}><ShieldCheck size={16}/>确认范围，开启管家</button>
      </section>}
      <div className="steward-workspace"><section className="steward-main" aria-label="发现与下一步">
        <div className="steward-section-head"><h2>发现与下一步</h2>{selected && <label>回顾版本<select aria-label="回顾版本" value={selected.id} onChange={e=>{setRunId(e.target.value);setAdjust(null);}}>{view.runs.filter(r=>r.state==='complete').map(r=><option value={r.id} key={r.id}>{formatTime(r.createdAt)} · {r.reason}</option>)}</select></label>}</div>
        {view?.busy && <div className="steward-info" role="status">正在核对授权范围并形成建议；关闭管家可中断。</div>}
        {view?.runs[0] && view.runs[0].state !== 'complete' && view.runs[0].state !== 'running' && <div className="steward-info">最近一次：{view.runs[0].error} 历史版本仍可核对。</div>}
        {selected ? <>
          <section className="steward-summary"><p>{selected.summary}</p><small>{formatTime(selected.createdAt)} · {selected.reason} · 待你核实</small></section>
          {stale && <div className="steward-info">资料、档案或计划已有变化。这是历史推测，不能直接应用；请重新回顾。</div>}
          <div className="steward-suggestions">{selected.suggestions.map(s=><article key={s.id} className="steward-suggestion">
            <div className="steward-section-head"><h3>{s.issue}</h3><span className="steward-tag">{s.state === 'drafted' ? '已保存草稿' : s.state === 'declined' ? '已拒绝' : '待确认'}</span></div>
            <p className="steward-muted">可能的解释：{s.explanation}</p><Evidence citations={s.citations} run={selected}/>
            <dl><div><dt>具体调整</dt><dd>{s.change}</dd></div><div><dt>如何验证</dt><dd>{s.verify}</dd></div></dl>
            {s.reason && <p>你的反馈：{s.reason}</p>}
            {s.state === 'pending' && <div className="steward-controls"><button className="btn btn-primary" disabled={stale || unavailable} onClick={()=>setAdjust({run:selected,suggestion:s,title:s.change.slice(0,180),steps:s.steps ?? s.change,minutes:s.minutes ?? 20})}><Pencil size={15}/>{s.taskKey ? '编辑计划调整' : '补充为新任务'}</button>
              <button className="btn" disabled={stale || unavailable} onClick={()=>{const reason=window.prompt('哪里不适合你？（保留为下一轮反馈）');if(reason?.trim())void act(async()=>{await stewardRequest('decline',{projectId,runId:selected.id,suggestionId:s.id,reason});});}}>不采用</button></div>}
            {s.state === 'drafted' && <a href={`#project/${projectId}`} className="btn">检查排程并确认启用 <ArrowUpRight size={15}/></a>}
          </article>)}</div>
          {selected.questions.length > 0 && <section className="steward-questions"><h3>还需要你补充的事实</h3><ul>{selected.questions.map(q=><li key={q}>{q}</li>)}</ul><p className="steward-muted">可以在右侧补充档案，或在下方记录真实执行结果。</p></section>}
          {!!selected.external.length && <section><h3>公开资源</h3><ResourceList sources={selected.external}/></section>}
          <details className="steward-log"><summary>本次资料覆盖与限制</summary><ul>{selected.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul><p>纳入 {selected.evidence.length} 个原文片段。引用核对不等于因果解释正确。</p></details>
        </> : <section className="steward-empty"><BookOpen size={30}/><h3>让一段真实记录，带来具体改变</h3><p>选择四级项目并授权资料，先核对你的目标、基础和时间，再让管家提出可验证的下一步。没有记录时，不替你编造问题。</p><button className="btn" onClick={openGrant}>选择资料范围</button></section>}
        {adjust && <section className="steward-adjust" ref={adjustRef}><div className="steward-section-head"><h3>核对这次计划调整</h3><button className="btn" onClick={()=>setAdjust(null)}><X size={15}/>取消</button></div>
          {!adjust.suggestion.taskKey && <label>新任务标题<input value={adjust.title} onChange={e=>setAdjust(a=>a&&({...a,title:e.target.value}))}/></label>}
          <label>具体步骤<textarea rows={4} value={adjust.steps} onChange={e=>setAdjust(a=>a&&({...a,steps:e.target.value}))}/></label>
          <label>预计分钟<input type="number" min={1} max={720} value={adjust.minutes} onChange={e=>setAdjust(a=>a&&({...a,minutes:Number(e.target.value)}))}/></label>
          <p>只保存到原项目草稿，保护已完成、进行中与手动锁定任务。排程与依赖需在完整计划页检查，确认后才启用。</p>
          <button className="btn btn-primary" disabled={unavailable || stale} onClick={()=>void act(async()=>{const response=await stewardRequest<{conflicts?:string[]}>('draft',{projectId,runId:adjust.run.id,suggestionId:adjust.suggestion.id,steps:adjust.steps,minutes:adjust.minutes,title:adjust.title,create:!adjust.suggestion.taskKey,confirmed:true});await refreshState();setAdjust(null);setNotice(`已保存计划草稿，尚未启用。${response.conflicts?.length ? `存在 ${response.conflicts.length} 项排程冲突，请到完整计划页处理。` : '请到完整计划页核对排程。'}`);})}><Check size={16}/>确认并保存计划草稿</button>
        </section>}
        <section className="steward-result"><h2>真实结果，让下一轮更准确</h2><p>管家会读取已授权行动的实际用时、完成与结果。缺少准确率或错误类型时，在这里补充，不把空白当失败。</p>
          <form onSubmit={e=>{e.preventDefault();void act(async()=>{
            if (!view?.settings?.scope.experiences) throw new Error('先在资料范围中授权本项目经历；结果才能进入后续回顾');
            if (recordId) {const r=await experienceRequest<{version:number;note:string}>(`/detail?id=${recordId}`);await experienceRequest('/update',{id:recordId,version:r.version,note:`${r.note}\n\n执行结果（用户记录）：${result}`});}
            else { const saved=await experienceRequest<{id:string;title:string}>('/create',{title:`${project.title} · 执行结果`,day:new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}),projectId,note:result});setResultRecords(records=>[saved,...records].slice(0,200));setResultTotal(total=>total+1); }
            setResult('');setNotice('真实结果已存入经历，下次回顾会纳入；没有额外调用 AI。');
          });}}>
            <label>保存位置<select value={recordId} onChange={e=>setRecordId(e.target.value)}><option value="">新建本项目结果记录</option>{resultRecords.map(r=><option value={r.id} key={r.id}>{r.title}</option>)}</select></label>
            {resultTotal > 200 && <p className="steward-muted">这里列出本项目最近 200 条经历；更早的记录可在经历记录页补充。</p>}
            <label>发生了什么？<textarea required maxLength={6000} rows={3} placeholder="例如：实际练习 25 分钟，10 题对 6 题；数字比较题仍容易混淆。" value={result} onChange={e=>setResult(e.target.value)}/></label>
            <button className="btn" disabled={busy || !result.trim()}>保存结果（不调用 AI）</button>
          </form>
        </section>
      </section><aside className="steward-aside"><section className="steward-profile"><div className="steward-section-head"><h2>管家如何认识你</h2><button className="btn" onClick={()=>setMemoryEdit({text:'',kind:'fact'})}><Pencil size={14}/>补充</button></div><p className="steward-muted">事实、偏好与推测分开。AI 提出的档案，先由你核实。</p>
        {view?.memories.length ? view.memories.map(m=><article className="steward-memory" key={m.id}><span className="steward-tag">{kindName[m.kind]} · {m.confirmed ? '用户已核实' : '待核实'}</span><p>{m.text}</p><small>{formatTime(m.createdAt)}</small><button className="steward-edit-link" onClick={()=>setMemoryEdit({id:m.id,version:m.version,text:m.text,kind:m.kind})}>核实 / 纠正</button>
          {(m.citations.length > 0 || m.history.length > 0) && <details><summary>来源与变化历史</summary>{view.runs.find(r=>r.memories.some(saved=>saved.id===m.id)) ? <Evidence citations={m.citations} run={view.runs.find(r=>r.memories.some(saved=>saved.id===m.id))!}/> : m.citations.map((c,i)=><blockquote key={i}>{c.quote}</blockquote>)}{m.history.map((h,i)=><p className="steward-muted" key={i}>{formatTime(h.at)} · {kindName[h.kind]} · {h.text}</p>)}</details>}
        </article>) : <p className="steward-profile-empty">尚未形成档案。可先补充真实基础与偏好；不需要积累几个月才能开始。</p>}
        {memoryEdit && <form className="steward-memory-editor" ref={memoryRef} onSubmit={e=>{e.preventDefault();void act(async()=>{await stewardRequest('correct',{projectId,...memoryEdit,confirmed:true});setMemoryEdit(null);setNotice('你的档案已保存；旧版推测不会覆盖这次纠正。');});}}><label>类型<select value={memoryEdit.kind} onChange={e=>setMemoryEdit(m=>m&&({...m,kind:e.target.value as StewardMemory['kind']}))}><option value="fact">事实</option><option value="preference">偏好</option><option value="inference">推测</option></select></label><label>你的描述<textarea required rows={4} maxLength={1000} value={memoryEdit.text} onChange={e=>setMemoryEdit(m=>m&&({...m,text:e.target.value}))}/></label><div className="steward-controls"><button className="btn btn-primary" disabled={unavailable}>确认保存</button><button type="button" className="btn" onClick={()=>setMemoryEdit(null)}>取消</button></div></form>}
      </section>
      <section className="steward-search"><h3><Search size={17}/>进一步找资料</h3><p>公开主题可自动检索。若要用私人原文搜索，请每次核对准确查询后确认。</p><form onSubmit={e=>{e.preventDefault();void act(async()=>{setResources(await stewardRequest('search',{projectId,query,confirmed:queryConfirm}));setQueryConfirm(false);});}}><label>这段内容将发给搜索引擎<input maxLength={80} value={query} onChange={e=>{setQuery(e.target.value);setQueryConfirm(false);}} placeholder="四级数字比较听力 免费练习"/></label><label className="steward-consent"><input type="checkbox" checked={queryConfirm} onChange={e=>setQueryConfirm(e.target.checked)}/>仅本次：确认发送上面完整查询</label><button className="btn" disabled={unavailable || !view?.authorized || !queryConfirm || !query.trim()}>确认查询并搜索</button></form>{resources && <><ResourceList sources={resources.sources}/>{resources.warnings.map(w=><p key={w}>{w}</p>)}</>}</section>
      <details className="steward-log"><summary>运行记录与资料覆盖</summary>{view?.runs.map(r=><div key={r.id}><small>{formatTime(r.createdAt)} · {r.automatic?'自动':'手动'} · {r.reason}</small><p>{r.state==='complete'?'已完成':r.state==='running'?'分析中':r.error}</p></div>)}{view?.coverage.map((w,i)=><p key={i}>{w}</p>)}</details>
      <p className="steward-muted">管家档案与运行记录随设置里的 SQLite 备份保存。经历原附件请使用经历记录的 ZIP 备份。</p>
      </aside></div>
    </>}
  </div>;
}
