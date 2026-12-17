import { useEffect, useRef, useState } from 'react'
import { Sparkles, X } from 'lucide-react'
import { planRequest } from '../api'
import { isAiConfigured, loadAiConfig } from '../ai'
import type { PlanDraft, PlanProfile, PlanTask } from '../lib/project-plan'
import PlanSchedulePreview from './PlanSchedulePreview'

const FIELDS = ['title', 'stage', 'minutes', 'weight', 'why', 'steps', 'criterion', 'dependencies', 'resources', 'timing', 'series'] as const
function taskText(t: PlanTask, tasks: PlanTask[]) {
  return `名称：${t.title}\n阶段：${t.stage}\n总时长：${t.minutes}分钟\n日期：${t.timing ? `${t.timing.startDay} 至 ${t.timing.endDay}${t.timing.everyDays ? ` · 每${t.timing.everyDays}天一次` : ''}` : '按预算排程'}\n贡献评分：${t.weight}/100\n理由：${t.why}\n步骤：${t.steps}\n完成标准：${t.criterion}\n前置：${t.dependencies.map(k => tasks.find(x => x.key === k)?.title ?? k).join('、') || '无'}\n资源：${t.resources.map(r => `${r.title} ${r.url}`).join('\n') || '暂无入口'}`
}

export default function PlanAiRevision({ draft, profile, selected, scope, onScope, busy, onBusy, onAdopt, onSync, onClose }: {
  draft: PlanDraft; profile: PlanProfile; selected?: PlanTask; scope: 'all' | 'task'
  onScope: (value: 'all' | 'task') => void; busy: boolean; onBusy: (label: string) => void
  onAdopt: (value: PlanDraft) => void; onSync: (value: PlanDraft) => void; onClose: () => void
}) {
  const [instruction, setInstruction] = useState('')
  const [proposal, setProposal] = useState<{ draft: PlanDraft; origin: string; before: PlanTask[] } | null>(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [needsSync, setNeedsSync] = useState(false)
  const [syncNotice, setSyncNotice] = useState('')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const origin = JSON.stringify({ token: draft.token, tasks: draft.tasks, profile, fingerprint: draft.fingerprint, projectId: draft.projectId })
  const stale = proposal && origin !== proposal.origin
  const target = scope === 'task' ? selected : undefined
  const differences = proposal ? [...new Set([...proposal.before.map(t => t.key), ...proposal.draft.tasks.map(t => t.key)])].flatMap(key => {
    const before = proposal.before.find(t => t.key === key), after = proposal.draft.tasks.find(t => t.key === key)
    return !before || !after || FIELDS.some(k => JSON.stringify(before[k]) !== JSON.stringify(after[k])) ? [{ key, before, after }] : []
  }) : []
  const ask = async () => {
    if (controller.current || busy || !instruction.trim() || (scope === 'task' && (!target || target.protected))) return
    const abort = new AbortController(); controller.current = abort
    setWorking(true); onBusy('AI正在按你的意见修改，最长约90秒…'); setError(''); setProposal(null)
    try {
      const next = await planRequest<PlanDraft>('revise', { projectId: draft.projectId, profile, tasks: draft.tasks, fingerprint: draft.fingerprint, instruction: instruction.trim(), targetKey: target?.key, ai: loadAiConfig() }, abort.signal)
      if (!abort.signal.aborted) setProposal({ draft: next, origin, before: draft.tasks })
    } catch (e) { const message = e instanceof Error ? e.message : '修改失败，原草稿未修改；请重试。'; setNeedsSync(message.includes('来源已变化')); setError(abort.signal.aborted ? '已取消，原草稿未修改。修改要求仍在，可以重试。' : message) }
    finally { controller.current = null; setWorking(false); onBusy('') }
  }
  const adopt = async () => {
    if (!proposal || stale || busy || !differences.length) return
    onBusy('正在检查并保存修改后的草稿…'); setError('')
    try {
      const next = await planRequest<PlanDraft>('preview', { projectId: draft.projectId, profile: proposal.draft.profile, tasks: proposal.draft.tasks, fingerprint: proposal.draft.fingerprint, draftToken: draft.token, recoveredEdits: proposal.draft.recoveredEdits ?? draft.recoveredEdits })
      onAdopt(next)
    } catch (e) { const message = e instanceof Error ? e.message : '采用失败，请重试；原计划未修改。'; setError(message); setNeedsSync(message.includes('来源已变化')) }
    finally { onBusy('') }
  }
  const recover = async () => {
    if (busy) return
    onBusy('正在同步最新进度，保留你的编辑…'); setError('')
    try {
      const next = await planRequest<PlanDraft>('sync', { projectId: draft.projectId, profile, tasks: draft.tasks, draftToken: draft.token, sourceTasks: draft.sourceTasks, recoveredEdits: draft.recoveredEdits })
      onSync(next); setProposal(null); setNeedsSync(false); setSyncNotice('已同步最新进度。你的修改要求仍在；请核对恢复记录，再生成修改建议。没有保存或启用计划。')
    } catch (e) { setError(e instanceof Error ? e.message : '同步失败；编辑和修改要求仍保留。') }
    finally { onBusy('') }
  }
  const extend = async () => {
    if (busy) return
    onBusy('正在按现有训练补齐到目标日…'); setError(''); setProposal(null)
    try {
      const next = await planRequest<PlanDraft>('extend', { projectId: draft.projectId, profile, tasks: draft.tasks, draftToken: draft.token, sourceTasks: draft.sourceTasks, recoveredEdits: draft.recoveredEdits })
      setProposal({ draft: next, origin, before: draft.tasks }); setNeedsSync(false)
    } catch (e) { setError(e instanceof Error ? e.message : '补齐失败；原草稿仍保留。') }
    finally { onBusy('') }
  }
  return <section className="pp-ai-revision" aria-labelledby="pp-ai-revision-title">
    <div className="pp-section-head"><h2 id="pp-ai-revision-title"><Sparkles size={19} />让 AI 修改计划</h2><button className="btn btn-sm" disabled={busy} onClick={onClose} aria-label="收起 AI 修改"><X size={16} />收起</button></div>
    <div className="pp-revision-form"><label>修改范围<select value={scope} disabled={busy} onChange={e => { onScope(e.target.value as 'all' | 'task'); setProposal(null); setError('') }}><option value="all">整份计划</option><option value="task" disabled={!selected || selected.protected}>只改选中任务</option></select></label>{target && <p>当前任务：<strong>{target.title}</strong></p>}</div>
    {selected?.protected && <p>所选任务受保护，不会被 AI 覆盖；可修改整份计划，为它新增补充或细化任务。</p>}
    <label htmlFor="pp-revision-instruction">哪里不合适？希望怎么改？<textarea id="pp-revision-instruction" rows={3} maxLength={3000} disabled={busy} value={instruction} onChange={e => { setInstruction(e.target.value); setProposal(null) }} placeholder="例如：阅读任务太笼统，拆成每天25分钟；写清具体步骤和完成标准，保留听力安排。" /></label>
    <p className="pp-privacy">AI将收到修改要求、当前草稿（含未保存编辑）、本项目目标与基础、执行结果及关联决策/引用原则；不读取聊天或其他项目。只使用草稿已有资源，不联网编造新网址。预览不保存或启用计划。</p>
    <p className="pp-privacy">目标日与每日预算请通过「调整计划」修改。AI可调整任务内容、重复频率和阶段日期；「补齐持续备考」复用现有训练，增加错题回测、阶段测评和考前模拟，不消耗AI、不新增虚构网址。</p>
    <div className="pp-actions"><button className="btn" disabled={busy} onClick={() => void recover()}>同步最新进度，保留编辑</button><button className="btn" disabled={busy} onClick={() => void extend()}>补齐持续备考</button></div>
    {syncNotice && <p className="pp-message" role="status">{syncNotice}</p>}
    <div className="pp-actions"><button className="btn btn-primary" disabled={busy || !instruction.trim() || !isAiConfigured()} onClick={() => void ask()}>{working ? '正在生成修改建议…' : error ? '重试修改' : proposal ? '重新生成建议' : '生成修改建议'}</button>{working && <button className="btn" onClick={() => controller.current?.abort()}>取消请求</button>}{!isAiConfigured() && <span>请先在设置配置 AI。</span>}</div>
    {error && <div className="err" role="alert"><p>{error}</p>{needsSync && <><p>不用重新生成整份计划。先同步，输入框和不冲突的任务编辑会保留；冲突版本会留在恢复记录中。</p><button className="btn" disabled={busy} onClick={() => void recover()}>同步后继续修改</button></>}</div>}
    {proposal && <div className="pp-revision-result" aria-live="polite"><h3>修改前后对比 · 尚未采用</h3><PlanSchedulePreview key={proposal.draft.token} tasks={proposal.draft.tasks} profile={proposal.draft.profile}/>{proposal.draft.warnings.map(w=><p className="pp-warning" key={w}>{w}</p>)}<p>修改后共{proposal.draft.tasks.length}项任务，含{proposal.draft.tasks.filter(t => t.series).length}项独立重复练习；最后排程日：{proposal.draft.tasks.flatMap(t => t.slots.map(s => s.day)).sort().at(-1) ?? "尚未排入"}。</p>{stale && <p className="pp-warning">草稿或计划条件已变化，请重新生成建议，避免覆盖刚刚的编辑。</p>}{differences.length ? <details className="pp-diff-list"><summary>查看{differences.length}项修改详情</summary>{differences.map(({ key, before, after }) => <details key={key}><summary>{!before ? '新增' : !after ? '移除草稿任务' : '修改'}：{after?.title ?? before?.title}</summary><div className="pp-revision-compare"><div><strong>修改前</strong><pre>{before ? taskText(before, proposal.before) : '原草稿没有此任务'}</pre></div><div><strong>修改后</strong><pre>{after ? taskText(after, proposal.draft.tasks) : '仅移除未启用的新任务，不删除行动池既有任务'}</pre></div></div></details>)}</details> : <p>AI没有提出可采用的内容变化。可以补充要求后重试；原草稿保留。</p>}{proposal.draft.conflicts.map(c => <p className="err" key={c}>{c}</p>)}<p>采用会替换并保存本页草稿，重新检查排程；当前启用计划与行动池不变。启用仍需在下方再次确认。</p><div className="pp-actions"><button className="btn btn-primary" disabled={busy || Boolean(stale) || !differences.length} onClick={() => void adopt()}>采用修改并保存草稿</button><button className="btn" disabled={busy} onClick={() => setProposal(null)}>放弃建议，保留原草稿</button></div></div>}
  </section>
}
