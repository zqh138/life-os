import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock3, ListTree, Network, Play, Plus, RefreshCw, Save, Sparkles, Target } from 'lucide-react'
import { planRequest, refreshState, useServerState } from '../api'
import { isAiConfigured, loadAiConfig } from '../ai'
import { addDays, todayDay, weekDays, type PlanDraft, type PlanProfile, type PlanResource, type PlanTask } from '../lib/project-plan'
import { canStartAction } from '../lib/action-eligibility'
import './ProjectPlan.css'
import { DependencyGraph, PlanTimeline } from './ProjectPlanCharts'
import PlanAiRevision from '../components/PlanAiRevision'
import PlanTimingEditor from '../components/PlanTimingEditor'

type View = 'overview' | 'table' | 'outline' | 'graph' | 'calendar'
type TaskForm = { actual: string; result: string; accuracy: string; finish: boolean; resourceTitle: string; resourceUrl: string }
const EMPTY_FORM: TaskForm = { actual: '', result: '', accuracy: '', finish: true, resourceTitle: '', resourceUrl: '' }
const VIEWS: { id: View; label: string; icon: typeof CalendarDays }[] = [{ id: 'overview', label: '总览', icon: Target }, { id: 'table', label: '计划表', icon: ListTree }, { id: 'outline', label: '阶段路线', icon: ListTree }, { id: 'graph', label: '任务关系', icon: Network }, { id: 'calendar', label: '日历', icon: CalendarDays }]
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const statusText: Record<string, string> = { todo: '未开始', in_progress: '进行中', blocked: '阻塞', done: '已完成', abandoned: '已放弃' }
function shortDay(day: string): string { return `${Number(day.slice(5, 7))}/${Number(day.slice(8))} ${WEEK[new Date(day + 'T00:00:00Z').getUTCDay()]}` }
function nav(page: string) { window.dispatchEvent(new CustomEvent('life-os-nav', { detail: { page } })) }
function resourceLabel(r: PlanResource) { return r.status === 'reachable' ? '网址有响应 · 内容/费用需确认' : r.status === 'unavailable' ? '检查未通过 · 可替换' : '尚未核验 · 费用/登录未知' }

export default function ProjectPlan({ projectId, onBack }: { projectId: number; onBack: () => void }) {
  const state = useServerState()
  const project = state?.projects.find(p => p.id === projectId)
  const plan = state?.planner.plans.find(p => p.projectId === projectId)
  const metas = state?.planner.metas.filter(m => m.projectId === projectId) ?? []
  const [view, setView] = useState<View>('overview')
  const [day, setDay] = useState(todayDay())
  const [selected, setSelected] = useState('')
  const [draft, setDraft] = useState<PlanDraft | null>(null)
  const [editing, setEditing] = useState(false)
  const [intake, setIntake] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revisionOpen, setRevisionOpen] = useState(false)
  const [revisionScope, setRevisionScope] = useState<'all' | 'task'>('all')
  const revisionPanel = useRef<HTMLDivElement | null>(null)
  const [search, setSearch] = useState(true)
  const [profile, setProfile] = useState<PlanProfile>({ goal: '', baseline: '', startDay: todayDay(), deadline: '', globalMinutes: 60, projectMinutes: 60, weekdays: [1, 2, 3, 4, 5] })
  const [taskForms, setTaskForms] = useState<Record<string, TaskForm>>({})
  const initialized = useRef<number | null>(null)
  const inspector = useRef<HTMLElement | null>(null)
  const resources = useRef<HTMLHeadingElement | null>(null)
  const returnPosition = useRef<{ element: HTMLElement; top: number; windowTop: number; focus: HTMLElement | null } | null>(null)
  useEffect(() => {
    if (!state || initialized.current === projectId) return
    initialized.current = projectId
    const active = state.planner.plans.find(p => p.projectId === projectId)
    const saved = state.planner.drafts.find(d => d.projectId === projectId)
    setProfile(saved?.profile ?? active?.profile ?? { goal: project?.objective || project?.title || '', baseline: '', startDay: todayDay(), deadline: project?.dueAt ? todayDay(project.dueAt) : '', globalMinutes: state.planner.globalMinutes, projectMinutes: Math.min(60, state.planner.globalMinutes), weekdays: [1, 2, 3, 4, 5] })
    if (saved) { setDraft(saved); setEditing(true); setDirty(true) }
    setIntake(!active && !saved)
  }, [state, projectId, project])
  useEffect(() => { if (editing && draft && JSON.stringify(profile) !== JSON.stringify(draft.profile)) { setDirty(true); setChecked(false) } }, [profile, draft, editing])
  // 页面过午夜后更新今日投影，不把today布尔值当成长期计划。
  useEffect(() => { const timer = setInterval(() => { if (day === todayDay(Date.now() - 60000)) setDay(todayDay()) }, 60000); return () => clearInterval(timer) }, [day])
  const tasks: PlanTask[] = editing && draft ? draft.tasks : metas.map(m => {
    const action = state?.actions.find(a => a.id === m.actionId)
    return { ...m.task, title: action?.title ?? m.task.title, status: action?.status ?? m.task.status, minutes: action?.minutes ?? m.task.minutes, steps: action?.notes || m.task.steps, dependencies: action?.dependsOnIds.map(id => `a${id}`) ?? m.task.dependencies }
  })
  const chosen = tasks.find(t => t.key === selected) ?? tasks.find(t => t.status !== 'done') ?? tasks[0]
  const formKey = `${projectId}:${chosen?.key ?? ''}`
  const { actual, result, accuracy, finish, resourceTitle, resourceUrl } = taskForms[formKey] ?? EMPTY_FORM
  const updateForm = (patch: Partial<TaskForm>) => setTaskForms(forms => ({ ...forms, [formKey]: { ...(forms[formKey] ?? EMPTY_FORM), ...patch } }))
  const setActual = (value: string) => updateForm({ actual: value })
  const setResult = (value: string) => updateForm({ result: value })
  const setAccuracy = (value: string) => updateForm({ accuracy: value })
  const setFinish = (value: boolean) => updateForm({ finish: value })
  const setResourceTitle = (value: string) => updateForm({ resourceTitle: value })
  const setResourceUrl = (value: string) => updateForm({ resourceUrl: value })
  const stages = [...new Set([...metas.map(m => m.task.stage), ...tasks.map(t => t.stage)])].filter(stage => tasks.some(t => t.stage === stage))
  const days = weekDays(day)
  const dayTasks = tasks.filter(t => !['done', 'abandoned'].includes(t.status) && t.slots.some(s => s.day === day))
  const overdue = tasks.filter(t => !['done', 'abandoned'].includes(t.status) && t.slots.length && t.slots.at(-1)!.day < todayDay())
  const completed = tasks.filter(t => t.status === 'done').length
  const weightTotal = tasks.filter(t => !['done', 'abandoned'].includes(t.status)).reduce((sum, t) => sum + t.weight, 0)
  const pct = (t: PlanTask) => weightTotal && !['done', 'abandoned'].includes(t.status) ? Math.round(t.weight / weightTotal * 100) : 0
  const canRun = (t: PlanTask) => {
    const action = state?.actions.find(a => a.id === t.existingId)
    return !editing && !!state && !!action && canStartAction({ ...action, status: action.status === 'in_progress' ? 'todo' : action.status }, state.actions, state.projects)
  }
  const operate = async (label: string, job: () => Promise<void>) => {
    setBusy(label); setError(''); setNotice('')
    try { await job() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy('') }
  }
  const select = (key: string) => { setSelected(key) }
  const showDetails = () => {
    const element = document.querySelector<HTMLElement>('main') ?? document.documentElement
    returnPosition.current = { element, top: element.scrollTop, windowTop: window.scrollY, focus: document.activeElement instanceof HTMLElement ? document.activeElement : null }
    inspector.current?.scrollIntoView({ behavior: 'instant', block: 'start' })
    inspector.current?.focus({ preventScroll: true })
  }
  const backToView = () => {
    const position = returnPosition.current
    if (position) { position.element.scrollTo({ top: position.top, behavior: 'instant' }); window.scrollTo({ top: position.windowTop, behavior: 'instant' }); position.focus?.focus({ preventScroll: true }) }
  }
  const edit = (key: string, patch: Partial<PlanTask>) => {
    setDraft(d => d ? { ...d, tasks: d.tasks.map(t => t.key === key ? { ...t, ...patch, source: 'manual' } : t) } : null)
    setDirty(true); setChecked(false)
  }
  const openIntake = () => { setProfile(p => ({ ...p, startDay: p.startDay < todayDay() ? todayDay() : p.startDay })); setIntake(true); setError(''); setChecked(false) }
  const openRevision = (scope: 'all' | 'task') => operate('正在打开 AI 修改…', async () => {
    if (!editing || !draft) {
      const next = await planRequest<PlanDraft>('manual', { projectId, profile: plan?.profile ?? profile })
      setDraft(next); setProfile(next.profile); setEditing(true); setDirty(true); setChecked(false)
    }
    setRevisionScope(scope); setRevisionOpen(true); setIntake(false)
  })
  useEffect(() => { if (revisionOpen) revisionPanel.current?.scrollIntoView({ behavior: 'instant', block: 'start' }) }, [revisionOpen])
  const create = (ai: boolean) => operate(ai ? '正在生成计划，最长约90秒…' : '正在建立草稿…', async () => {
    const next = await planRequest<PlanDraft>(ai ? 'generate' : 'manual', { projectId, profile, ai: ai ? loadAiConfig() : undefined, search })
    setDraft(next); setEditing(true); setIntake(false); setDirty(!ai); setChecked(false); setView('table')
    setNotice(ai ? '计划只是草稿；请检查任务、资源和预算，再确认启用。' : '加入具体任务后，点击检查排程。')
  })
  const preview = () => operate('正在检查排程…', async () => {
    if (!draft) return
    const next = await planRequest<PlanDraft>('preview', { projectId, profile, tasks: draft.tasks, fingerprint: draft.fingerprint, draftToken: draft.token, recoveredEdits: draft.recoveredEdits })
    setDraft(next); setDirty(false); setChecked(false); setNotice(next.conflicts.length ? '排程有冲突，原计划没有改变。' : '排程检查完成，草稿已保存；确认后才启用。')
  })
  const sync = () => operate('正在同步最新进度并保留编辑…', async () => {
    if (!draft) return
    const next = await planRequest<PlanDraft>('sync', { projectId, profile, tasks: draft.tasks, draftToken: draft.token, sourceTasks: draft.sourceTasks, recoveredEdits: draft.recoveredEdits })
    setDraft(next); setDirty(true); setChecked(false); setNotice('最新进度已同步，未保存编辑保留。冲突的本地版本在「恢复记录」中；请核对后检查排程。')
  })
  const add = () => {
    if (!draft) return
    const task: PlanTask = { key: `n${crypto.randomUUID().replaceAll('-', '')}`, title: '新任务', stage: stages[0] ?? '第一阶段', minutes: 25, weight: 50, why: '请写出这项任务为什么有助于目标', steps: '请补充具体执行步骤', criterion: '请补充可检查的完成标准', dependencies: [], resources: [], status: 'todo', protected: false, source: 'manual', slots: [] }
    setDraft({ ...draft, tasks: [...draft.tasks, task] }); setDirty(true); setChecked(false); select(task.key)
  }
  const checkResource = () => operate('正在核验资源…', async () => {
    if (!chosen) return
    const r = await planRequest<PlanResource>('verify', { url: resourceUrl, title: resourceTitle })
    if (editing) {
      if (chosen.protected) throw new Error('受保护任务的资源请在启用计划后单独编辑')
      edit(chosen.key, { resources: [...chosen.resources.filter(old => old.url !== r.url), r].slice(-5) })
    } else await planRequest('resource', { actionId: chosen.existingId, resource: r })
    setResourceUrl(''); setResourceTitle(''); setNotice(r.status === 'reachable' ? '网址有响应；这不代表内容永久免费或无需登录。' : '资源检查未通过，已明确标记；可以打开确认或替换。')
  })
  const startTask = (t: PlanTask) => operate('正在开始任务…', async () => {
    if (!t.existingId || !canRun(t)) throw new Error('请先启用计划、恢复项目并完成前置任务')
    await planRequest('start', { actionId: t.existingId }); select(t.key)
    inspector.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); setNotice('任务已开始。打开学习入口，结束后记录实际用时和结果。')
  })
  const card = (t: PlanTask, minutes?: number) => <div className={`pp-task${chosen?.key === t.key ? ' selected' : ''}`} key={t.key}>
    <button className="pp-select-task" aria-label={`查看任务：${t.title}`} aria-pressed={chosen?.key === t.key} onClick={() => select(t.key)}><span className={`pp-state ${t.status}`}>{t.status === 'done' ? <CheckCircle2 size={18} /> : <span className="pp-dot" />}</span><span><strong>{t.title}</strong><small>{t.stage} · {statusText[t.status]}{editing ? ' · 草稿' : ''}</small></span></button>
    <div className="pp-task-time"><strong>{minutes ?? t.minutes}<small> 分钟</small></strong><small>{t.source === 'ai' ? 'AI估算' : '贡献评分'} {t.weight}/100</small></div>
    <div className="pp-task-resource">{t.resources[0] ? <a className="btn btn-sm" href={t.resources[0].url} target="_blank" rel="noopener noreferrer">学习入口 <ArrowUpRight size={14} /></a> : <button className="btn btn-sm" onClick={() => { select(t.key); inspector.current?.scrollIntoView({ behavior: 'smooth' }) }}>添加学习入口</button>}<small>{t.resources[0] ? resourceLabel(t.resources[0]) : '暂无资源'}</small></div>
  </div>
  const week = (full: boolean) => <section className="pp-week"><div className="pp-section-head"><h2>{full ? '周日历' : '本周安排'}</h2><div className="pp-week-nav"><button aria-label="上一周" onClick={() => setDay(addDays(day, -7))}><ChevronLeft size={17} /></button><span>{days[0].slice(5)} — {days[6].slice(5)}</span><button aria-label="下一周" onClick={() => setDay(addDays(day, 7))}><ChevronRight size={17} /></button><button onClick={() => setDay(todayDay())}>今天</button></div></div><div className={`pp-days${full ? ' full' : ''}`}>{days.map(d => {
    const list = tasks.filter(t => t.slots.some(s => s.day === d) && t.status !== 'abandoned')
    const minutes = list.filter(t => t.status !== 'done').reduce((sum, t) => sum + t.slots.filter(s => s.day === d).reduce((n, s) => n + s.minutes, 0), 0)
    return <div className={`pp-day${d === day ? ' selected' : ''}`} key={d}><button className="pp-day-heading" onClick={() => { setDay(d); if (!full) setView('overview') }}>{shortDay(d)}{d === todayDay() && <small>今天</small>}</button>{list.length ? list.map(t => <button className={`pp-day-task${t.key === chosen?.key ? ' selected' : ''}`} onClick={() => select(t.key)} key={t.key}><span>{t.title}</span>{full && <small>{t.slots.filter(s => s.day === d).reduce((n, s) => n + s.minutes, 0)}分钟 · {statusText[t.status]}</small>}</button>) : <small className="pp-day-empty">{d < profile.startDay || d > profile.deadline ? '计划范围外' : !profile.weekdays.includes(new Date(d + 'T00:00:00Z').getUTCDay()) ? '休息日 · 未选择投入' : '空缺 · 尚未排任务'}</small>}<small className="pp-day-total">待执行 {minutes}分钟</small></div>
  })}</div></section>
  if (!state) return <div className="pp-page"><h1>完整计划</h1><p>正在读取本机数据…</p><button className="btn" onClick={() => void refreshState().catch(e => setError(String(e)))}>重新连接</button>{error && <p role="alert">{error}</p>}</div>
  if (!project || project.status === 'archived') return <div className="pp-page"><h1>这个项目不存在或已归档</h1><button className="btn" onClick={onBack}>返回行动池</button></div>
  const activeProfile = editing ? profile : plan?.profile
  return <div className="pp-page" aria-busy={!!busy}>
    <div className="pp-breadcrumb"><button onClick={onBack}><ArrowLeft size={14} /> 行动池</button><span>/</span><select aria-label="切换项目" value={projectId} onChange={e => { if ((dirty || busy) && !window.confirm('切换项目会丢失未检查的草稿编辑，是否继续？')) return; window.location.hash = `project/${e.target.value}` }}>{state.projects.filter(p => p.status !== 'archived').map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select></div>
    <header className="pp-header"><div><h1>{project.title}</h1><p>{project.objective || '把目标拆成每天可以开始的一步。'}</p></div><div className="pp-header-actions">{(draft || plan) && <button className="btn" disabled={!!busy} onClick={() => void openRevision('all')}><Sparkles size={16} />让 AI 修改</button>}<button className="btn btn-primary" disabled={!!busy} onClick={openIntake}><RefreshCw size={16} /> {plan ? '调整计划' : '建立完整计划'}</button></div></header>
    <div className="pp-facts"><span><CalendarDays size={17} /> 自定目标日 <strong>{activeProfile?.deadline || '待设置'}</strong></span><span><Clock3 size={17} /> 每日投入 <strong>{activeProfile?.projectMinutes ?? '—'} 分钟</strong></span><span><Target size={17} /> 项目进度 <strong>{completed} / {tasks.length} 任务</strong></span>{editing && <strong className="pp-draft-label">草稿 · 未启用</strong>}{plan && !editing && <small>第{plan.revision}版</small>}</div>
    {busy && <p className="pp-message" role="status">{busy}</p>}{error && <div className="err" role="alert">{error}<button className="btn btn-sm" onClick={() => setError('')}>关闭提示</button></div>}{notice && <p className="pp-message" role="status">{notice}</p>}
    {intake && <section className="pp-intake"><div className="pp-section-head"><h2>{plan ? '调整目标与预算' : '先给计划几个真实条件'}</h2>{(plan || draft) && <button className="btn btn-sm" disabled={!!busy} onClick={() => setIntake(false)}>收起</button>}</div><p>每天维护系统的时间与实际学习/工作投入分开。不了解基础可填写“不清楚，需要先测评”。</p><div className="pp-form-grid">
      <label className="pp-span">目标与验收结果<textarea value={profile.goal} onChange={e => setProfile({ ...profile, goal: e.target.value })} placeholder="例如：完成四级第一轮备考，并能在限时内完成模拟练习" /></label><label className="pp-span">当前基础、薄弱项、可用条件<textarea value={profile.baseline} onChange={e => setProfile({ ...profile, baseline: e.target.value })} placeholder="请填写真实基础，或说明需要先做基线测评" /></label>
      <label>计划开始日<input type="date" value={profile.startDay} onChange={e => setProfile({ ...profile, startDay: e.target.value })} /></label><label>自定目标日<input type="date" value={profile.deadline} onChange={e => setProfile({ ...profile, deadline: e.target.value })} /></label><label>所有项目每日总预算（分钟）<input type="number" min="5" max="720" value={profile.globalMinutes} onChange={e => setProfile({ ...profile, globalMinutes: Number(e.target.value) })} /></label><label>本项目每日预算（分钟）<input type="number" min="5" max="720" value={profile.projectMinutes} onChange={e => setProfile({ ...profile, projectMinutes: Number(e.target.value) })} /></label>
      <fieldset className="pp-span"><legend>哪些日子可以投入？</legend><div className="pp-weekdays">{[1, 2, 3, 4, 5, 6, 0].map(n => <label key={n}><input type="checkbox" checked={profile.weekdays.includes(n)} onChange={e => setProfile({ ...profile, weekdays: e.target.checked ? [...profile.weekdays, n] : profile.weekdays.filter(v => v !== n) })} />{WEEK[n]}</label>)}</div></fieldset>
      <label className="pp-span">关联决策（可选）<select value={profile.decisionId ?? ''} onChange={e => setProfile({ ...profile, decisionId: e.target.value ? Number(e.target.value) : undefined })}><option value="">不关联</option>{state.decisions.map(d => <option key={d.id} value={d.id}>{d.question}</option>)}</select></label>
    </div><label className="pp-check"><input type="checkbox" checked={search} onChange={e => setSearch(e.target.checked)} />生成时查找课程/练习入口（只向搜索发送项目标题；费用和登录要求需另行确认）</label><p className="pp-privacy">AI只收到本项目目标、任务、结果及选中决策与其引用原则；不发送API密钥给搜索，不读取聊天记录。请求最长约90秒，失败不改原计划。</p><div className="pp-actions"><button className="btn btn-primary" disabled={!!busy || !isAiConfigured()} onClick={() => void create(true)}>AI生成可编辑计划</button><button className="btn" disabled={!!busy} onClick={() => void create(false)}>手动建立草稿</button>{!isAiConfigured() && <button className="btn btn-sm" onClick={() => nav('settings')}>去配置AI</button>}</div></section>}
    {!intake && !tasks.length && !editing && <section className="pp-empty"><ListTree size={36} /><h2>这个目标还没有完整计划</h2><p>现有行动保留。补齐基础、目标日与投入时间后，生成或手动建立每日计划。</p><button className="btn btn-primary" onClick={openIntake}>设置计划条件</button></section>}
    {(tasks.length > 0 || editing) && <>
      <div className="pp-stage-strip">{stages.map((stage, i) => <button key={stage} onClick={() => { setView('outline'); const task = tasks.find(t => t.stage === stage && t.status !== 'done') ?? tasks.find(t => t.stage === stage); if (task) select(task.key) }} className={chosen?.stage === stage ? 'selected' : ''}><span>{i + 1}</span><div><strong>{stage}</strong><small>{tasks.filter(t => t.stage === stage && t.status === 'done').length}/{tasks.filter(t => t.stage === stage).length} 已完成</small></div></button>)}</div>
      <nav className="pp-tabs" aria-label="计划视图">{VIEWS.map(v => <button key={v.id} aria-pressed={view === v.id} className={view === v.id ? 'active' : ''} onClick={() => setView(v.id)}><v.icon size={16} />{v.label}</button>)}</nav>
      {editing && <section className="pp-draft-bar"><div><strong>先编辑，再检查，最后启用</strong><p>受保护的既有任务不会被AI覆盖。编辑后需重新检查；检查会保存草稿。</p></div><div className="pp-actions"><button className="btn" disabled={!!busy} onClick={() => void openRevision('all')}><Sparkles size={15} />让 AI 修改</button><button className="btn" disabled={!!busy} onClick={add}><Plus size={15} />加入任务</button><button className="btn btn-primary" disabled={!!busy} onClick={() => void preview()}><Save size={15} />检查排程 / 保存草稿</button>{plan && <button className="btn" disabled={!!busy} onClick={() => { if (dirty && !window.confirm('返回当前计划会放弃未检查的编辑，是否继续？')) return; setRevisionOpen(false); setEditing(false); setDirty(false); setError('') }}>看当前计划</button>}</div></section>}
      {editing && draft && <div className="pp-sync-strip"><span>遇到“来源已变化”？无需丢弃草稿。</span><button className="btn btn-sm" disabled={!!busy} onClick={() => void sync()}><RefreshCw size={15} />同步最新进度，保留编辑</button></div>}
      {editing && draft && revisionOpen && <div ref={revisionPanel} className="pp-revision-anchor"><PlanAiRevision draft={draft} profile={profile} selected={chosen} scope={revisionScope} onScope={setRevisionScope} busy={!!busy} onBusy={setBusy} onClose={() => setRevisionOpen(false)} onSync={next => { setDraft(next); setDirty(true); setChecked(false) }} onAdopt={next => { setDraft(next); setDirty(false); setChecked(false); setRevisionOpen(false); setNotice('修改已采用并保存为草稿；当前计划未改变，请检查后再确认启用。') }} /></div>}
      {editing && draft && !!draft.recoveredEdits?.length && <details className="pp-recovery"><summary>恢复记录：{draft.recoveredEdits.length}份本地版本，未被丢弃</summary><p>冲突任务使用最新进度；以下保留你原先的完整输入。需要保留的内容，可复制到补充任务中。未自动覆盖已有行动。</p>{draft.recoveredEdits.map((r, i) => <details key={i}><summary>{r.title}</summary><pre>{r.content}</pre></details>)}</details>}
      {chosen && <div className="pp-detail-jump"><span>已选：<strong>{chosen.title}</strong></span><button className="btn btn-sm" onClick={showDetails}>查看所选任务详情 <ArrowUpRight size={14} /></button></div>}
      <div className="pp-workspace"><div className="pp-main-panel">
        {view === 'overview' && <section className="pp-execution"><div className="pp-section-head"><h2>{day === todayDay() ? '今日任务' : '当天任务'}</h2><span>{shortDay(day)} · 待执行 {dayTasks.filter(t => t.status !== 'done').reduce((n, t) => n + t.slots.filter(s => s.day === day).reduce((v, s) => v + s.minutes, 0), 0)}分钟</span></div>{dayTasks.length ? dayTasks.map(t => card(t, t.slots.filter(s => s.day === day).reduce((n, s) => n + s.minutes, 0))) : <div className="pp-inline-empty">这一天没有排程。{editing ? '先检查草稿，才会生成日期。' : '可查看其他日期，或调整计划。'}</div>}<div className="pp-actions"><button className="btn btn-primary" disabled={!!busy || !dayTasks.some(canRun)} onClick={() => { const task = dayTasks.find(canRun); if (task) void startTask(task) }}><Play size={16} />开始当天任务</button><button className="btn" onClick={openIntake}>调整计划</button></div>{overdue.length > 0 && <details className="pp-overdue"><summary>{overdue.length}项未按计划完成 · 先记录结果或预览重排</summary>{overdue.map(t => card(t))}</details>}{week(false)}</section>}
        {view === 'calendar' && <>{week(true)}<PlanTimeline tasks={tasks} selected={chosen?.key ?? ''} onSelect={select} /></>}
        {view === 'graph' && <DependencyGraph tasks={tasks} selected={chosen?.key ?? ''} onSelect={select} />}
        {view === 'table' && <section className="pp-table-wrap"><table className="pp-table"><caption>{editing ? '可编辑计划草稿' : '完整计划表'} · 权重为相对贡献评分，不是考试分值</caption><thead><tr><th>任务</th><th>阶段</th><th>时长</th><th>权重</th><th>开始 / 结束</th><th>前置</th></tr></thead><tbody>{tasks.map(t => <tr key={t.key} className={t.key === chosen?.key ? 'selected' : ''}><td><button onClick={() => select(t.key)}>{t.title}</button><small>{t.protected ? '保留原任务' : statusText[t.status]}{t.source === 'ai' ? ' · AI估算' : ''}</small></td><td>{t.stage}</td><td>{t.minutes}分钟</td><td>{t.weight}/100</td><td>{t.slots[0]?.day.slice(5) ?? '待排'} — {t.slots.at(-1)?.day.slice(5) ?? '待排'}</td><td>{t.dependencies.map(k => tasks.find(x => x.key === k)?.title ?? '外部行动').join('、') || '无'}</td></tr>)}</tbody></table></section>}
        {view === 'outline' && <section className="pp-outline"><h2>按阶段推进</h2>{stages.map(stage => <details key={stage} open={chosen?.stage === stage}><summary><strong>{stage}</strong><span>{tasks.filter(t => t.stage === stage && t.status === 'done').length}/{tasks.filter(t => t.stage === stage).length} 已完成</span></summary>{tasks.filter(t => t.stage === stage).map(t => <div key={t.key}>{card(t)}<p className="pp-criterion-preview">验收：{t.criterion}</p></div>)}</details>)}</section>}
        {view === 'graph' && <section className="pp-relations"><h2>前置任务 → 当前任务 → 后续任务</h2><p>点击任何节点，所有视图共享选中任务；只有全部前置完成才可开始。</p><div className="pp-graph"><div><h3>前置依赖</h3>{chosen?.dependencies.length ? chosen.dependencies.map(k => { const t = tasks.find(x => x.key === k); return <button key={k} onClick={() => select(k)}>{t?.title ?? '外部行动'}<small>{t ? statusText[t.status] : '请到行动池查看'}</small></button> }) : <p>没有前置任务</p>}</div><ChevronRight aria-hidden="true" /><div className="pp-graph-current"><h3>选中的任务</h3><button onClick={() => inspector.current?.scrollIntoView({ behavior: 'smooth' })}>{chosen?.title}<small>{chosen?.minutes}分钟 · 评分{chosen?.weight}/100</small></button></div><ChevronRight aria-hidden="true" /><div><h3>直接后续</h3>{tasks.filter(t => t.dependencies.includes(chosen?.key ?? '')).length ? tasks.filter(t => t.dependencies.includes(chosen?.key ?? '')).map(t => <button key={t.key} onClick={() => select(t.key)}>{t.title}<small>{statusText[t.status]}</small></button>) : <p>这一步直接支持目标</p>}</div></div><details><summary>查看整个项目的依赖清单（{tasks.length}项）</summary>{tasks.map(t => <button className="pp-dependency-line" key={t.key} onClick={() => select(t.key)}>{t.dependencies.map(k => tasks.find(x => x.key === k)?.title ?? '外部行动').join(' + ') || '起点'} → <strong>{t.title}</strong> → {t.stage}</button>)}</details></section>}
      </div>
      <aside className="pp-inspector" ref={inspector} tabIndex={-1} aria-label="选中任务详情"><div className="pp-inspector-head"><h2>任务详情</h2><button className="btn btn-sm pp-return" onClick={backToView}><ArrowLeft size={14} />返回视图</button></div>{chosen ? <>
        <h3>{chosen.title}</h3><p className="pp-status">{statusText[chosen.status]} · {chosen.stage}{editing ? ' · 草稿' : ''}</p><div className="pp-detail-values"><div><small>{chosen.source === 'ai' ? 'AI贡献估算' : '贡献评分'}</small><strong>{chosen.weight}<small>/100</small></strong><small>占未完成任务评分 {pct(chosen)}%</small></div><div><small>预计总用时</small><strong>{chosen.minutes}<small>分钟</small></strong></div></div>
        {!chosen.protected && <button className="btn btn-sm" disabled={!!busy || (!draft && !plan)} onClick={() => void openRevision('task')}><Sparkles size={15} />让 AI 修改这项任务</button>}
        {editing && !chosen.protected && <PlanTimingEditor task={chosen} profile={profile} onChange={timing => edit(chosen.key, { timing })} />}
        {chosen.timing && <p className="pp-task-dates">日期窗口：{chosen.timing.startDay} — {chosen.timing.endDay}{chosen.series && ' · 独立每日任务'}</p>}
        <div className="pp-quick-dependencies"><strong>前置条件</strong>{chosen.dependencies.length ? chosen.dependencies.map(key => { const task = tasks.find(t => t.key === key); return <button key={key} onClick={() => select(key)}>{task?.title ?? '外部行动'} · {task ? statusText[task.status] : '请核对'}</button> }) : <span>无，可独立推进</span>}</div>
        <div className="pp-actions pp-quick-actions">{!editing && !['done', 'abandoned'].includes(chosen.status) && <button className="btn btn-primary btn-sm" disabled={!!busy || !canRun(chosen) || chosen.status === 'in_progress'} onClick={() => void startTask(chosen)}><Play size={14} />{chosen.status === 'in_progress' ? '正在进行' : '开始任务'}</button>}{chosen.resources[0] ? <a className="btn btn-sm" href={chosen.resources[0].url} target="_blank" rel="noopener noreferrer">学习入口 <ArrowUpRight size={14} /></a> : <button className="btn btn-sm" onClick={() => resources.current?.scrollIntoView({ behavior: 'instant', block: 'nearest' })}>添加学习入口</button>}</div>
        {editing && !chosen.protected ? <div className="pp-editor"><h3>编辑这项任务</h3><label>名称<input value={chosen.title} onChange={e => edit(chosen.key, { title: e.target.value })} /></label><label>阶段<input value={chosen.stage} onChange={e => edit(chosen.key, { stage: e.target.value })} /></label><div className="pp-form-grid"><label>总时长（分钟）<input type="number" min="1" value={chosen.minutes} onChange={e => edit(chosen.key, { minutes: Number(e.target.value) })} /></label><label>贡献评分1–100<input type="number" min="1" max="100" value={chosen.weight} onChange={e => edit(chosen.key, { weight: Number(e.target.value) })} /></label></div><label>为什么做 / 权重理由<textarea value={chosen.why} onChange={e => edit(chosen.key, { why: e.target.value })} /></label><label>具体步骤<textarea value={chosen.steps} onChange={e => edit(chosen.key, { steps: e.target.value })} /></label><label>完成标准<textarea value={chosen.criterion} onChange={e => edit(chosen.key, { criterion: e.target.value })} /></label><fieldset><legend>前置任务（可多选）</legend>{tasks.filter(t => t.key !== chosen.key).map(t => <label className="pp-check" key={t.key}><input type="checkbox" checked={chosen.dependencies.includes(t.key)} onChange={e => edit(chosen.key, { dependencies: e.target.checked ? [...chosen.dependencies, t.key] : chosen.dependencies.filter(k => k !== t.key) })} />{t.title}</label>)}</fieldset>{!chosen.existingId && <button className="btn btn-sm" onClick={() => { if (tasks.some(t => t.dependencies.includes(chosen.key))) { setError('其他任务依赖这项任务，请先解除依赖再删除'); return } setDraft(d => d ? { ...d, tasks: d.tasks.filter(t => t.key !== chosen.key) } : d); setDirty(true); setChecked(false) }}>从草稿移除</button>}</div> : <><h3>为什么做这个任务</h3><p>{chosen.why}</p><h3>具体步骤</h3><p className="pp-prewrap">{chosen.steps}</p><h3>完成标准</h3><p>{chosen.criterion}</p></>}
        <h3>前置与后续关系</h3><div className="pp-chain">{chosen.dependencies.map(k => <button key={k} onClick={() => select(k)}>{tasks.find(t => t.key === k)?.title ?? '外部行动'}<small>前置</small></button>)}<strong>{chosen.title}</strong>{tasks.filter(t => t.dependencies.includes(chosen.key)).map(t => <button key={t.key} onClick={() => select(t.key)}>{t.title}<small>后续</small></button>)}</div>
        <h3 ref={resources}>学习 / 工作资源</h3>{chosen.resources.length ? chosen.resources.map(r => <div className="pp-resource" key={r.url}><a href={r.url} target="_blank" rel="noopener noreferrer">{r.title}<ArrowUpRight size={15} /></a><small>{resourceLabel(r)}</small><small>{r.access}</small>{editing && !chosen.protected && <button className="btn btn-sm" onClick={() => edit(chosen.key, { resources: chosen.resources.filter(v => v.url !== r.url) })}>移除</button>}</div>) : <p>没有学习入口。可以添加你确认的课程、练习或工作资料网址。</p>}
        {(!editing || !chosen.protected) && <details className="pp-resource-editor"><summary>添加或替换资源入口</summary><label>资源名称<input value={resourceTitle} onChange={e => setResourceTitle(e.target.value)} placeholder="课程 / 练习名称" /></label><label>公共HTTPS网址<input type="url" value={resourceUrl} onChange={e => setResourceUrl(e.target.value)} placeholder="https://…" /></label><button className="btn btn-sm" disabled={!!busy || !resourceUrl || !resourceTitle} onClick={() => void checkResource()}>核验并保存入口</button></details>}
        {!editing && !['done', 'abandoned'].includes(chosen.status) && <section className="pp-feedback"><h3>执行与记录</h3><button className="btn btn-primary" disabled={!!busy || !canRun(chosen) || chosen.status === 'in_progress'} onClick={() => void startTask(chosen)}><Play size={15} />开始这项任务</button>{!canRun(chosen) && <p>项目非进行中或前置任务未完成，暂不能开始。</p>}<label>本次实际用时（分钟）<input type="number" min="0" max="1440" value={actual} onChange={e => setActual(e.target.value)} /></label><label>一句话结果<textarea value={result} onChange={e => setResult(e.target.value)} placeholder="做到了什么？卡在哪里？下次需要怎么调整？" /></label><label>正确率（可选，%）<input type="number" min="0" max="100" value={accuracy} onChange={e => setAccuracy(e.target.value)} /></label><label className="pp-check"><input type="checkbox" checked={finish} onChange={e => setFinish(e.target.checked)} />已达到完成标准（否则只记录本次进展）</label><button className="btn" disabled={!!busy || actual === '' || !result.trim() || !canRun(chosen)} onClick={() => void operate('正在记录结果…', async () => { await planRequest('result', { actionId: chosen.existingId, minutes: Number(actual), result, done: finish, accuracy: accuracy === '' ? undefined : Number(accuracy) }); setActual(''); setResult(''); setAccuracy(''); setNotice(finish ? '已完成，同步行动池与人生大树。结果会用于后续重排与复盘。' : '已保存进展，任务保持进行中。') })}>保存结果{finish ? '并完成' : '，继续进行'}</button></section>}
        {metas.find(m => m.actionId === chosen.existingId)?.feedback && <section className="pp-feedback-history"><h3>已记录结果</h3><p>累计实际用时 {metas.find(m => m.actionId === chosen.existingId)!.feedback!.minutes}分钟</p><p className="pp-prewrap">{metas.find(m => m.actionId === chosen.existingId)!.feedback!.result}</p></section>}
      </> : <p>在草稿加入任务，或从左侧选择任务。</p>}</aside></div>
      {editing && draft && <section className="pp-confirm"><h2>确认前检查</h2>{dirty && <p>你有未检查的编辑，请先检查排程；现在不能启用。</p>}{draft.conflicts.map(c => <p className="err" key={c}>{c}</p>)}{draft.warnings.map(w => <p className="pp-warning" key={w}>{w}</p>)}<details open><summary>本次调整影响（{draft.changes.length}条）</summary>{draft.changes.length ? <ul>{draft.changes.map((c, i) => <li key={i}>{c}</li>)}</ul> : <p>检查后展示新增任务与日期/工作量变化。</p>}</details><label className="pp-check"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} />我已检查任务、时间预算与资源入口，确认启用这份计划</label><button className="btn btn-primary" disabled={!!busy || dirty || !checked || !!draft.conflicts.length || !tasks.length} onClick={() => void operate('正在启用计划…', async () => { await planRequest('activate', { projectId, token: draft.token, confirmed: true }); setDraft(null); setEditing(false); setDirty(false); setChecked(false); setView('overview'); setDay(todayDay()); setNotice('计划已启用；行动池、大树与本页使用同一批任务。') })}>确认并启用计划</button></section>}
    </>}
    <footer className="pp-footer"><span>关联数据</span><button onClick={onBack}>行动池</button><button onClick={() => nav('journal')}>决策依据</button><button onClick={() => nav('principles')}>原则库</button><button onClick={() => nav('tree')}>人生大树</button><button onClick={() => nav('review')}>每周复盘</button></footer>
    {plan?.profile.decisionId && <p className="pp-link-evidence">关联决策：{state.decisions.find(d => d.id === plan.profile.decisionId)?.question ?? '原决策已删除（历史编号保留）'}。原则依据来自该决策引用的原则。</p>}
    {state.planner.history.some(h => h.projectId === projectId) && <details className="pp-history"><summary>计划版本记录</summary>{state.planner.history.filter(h => h.projectId === projectId).map(h => <div key={h.revision}><strong>第{h.revision}版 · {new Date(h.createdAt).toLocaleString('zh-CN')}</strong><ul>{h.changes.map((c, i) => <li key={i}>{c}</li>)}</ul></div>)}</details>}
  </div>
}
