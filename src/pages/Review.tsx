import { useMemo, useState } from 'react'
import { aiChat, isAiConfigured } from '../ai'
import { dayStr, fmtTime } from '../db'
import { useServerState } from '../api'

function startOfToday() {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export default function Review({ onNav }: { onNav: (page: 'principles' | 'journal') => void }) {
  const state = useServerState()
  const [narrative, setNarrative] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [capturedAt] = useState(() => Date.now())
  const data = useMemo(() => {
    if (!state) return null
    const today = startOfToday()
    const weekAgo = today - 6 * 86_400_000
    const weekActions = state.actions.filter((action) => action.createdAt >= weekAgo || (action.doneAt ?? 0) >= weekAgo)
    const done = weekActions.filter((action) => action.status === 'done')
    const overdue = state.actions.filter((action) => action.status !== 'done' && action.status !== 'abandoned' && action.dueAt && action.dueAt < today)
    const principleExperiments = state.principles.filter((principle) => principle.lifecycleStatus === 'experiment' || principle.lifecycleStatus === 'draft')
    const decisionExperiments = state.decisions.filter((decision) => decision.experimentStatus === 'experiment' || decision.experimentStatus === 'draft')
    const checkins = state.checkins.filter((checkin) => checkin.createdAt >= weekAgo)
    return { today, weekActions, done, overdue, principleExperiments, decisionExperiments, checkins }
  }, [state])

  const runNarrative = async () => {
    if (!data) return
    setLoading(true); setError('')
    try {
      setNarrative(await aiChat(
        '你是个人周复盘助手。只基于给你的聚合事实，输出三段简洁中文：本周事实、一个模式、下周一个可执行实验。不要诊断人格，不要编造数据，不超过 260 字。',
        JSON.stringify({ actionTotal: data.weekActions.length, completed: data.done.length, overdue: data.overdue.map((a) => a.title), principleExperiments: data.principleExperiments.map((p) => p.title), decisionExperiments: data.decisionExperiments.map((d) => d.question), moodCheckins: data.checkins.map((c) => ({ day: c.day, mood: c.mood, energy: c.energy })) }),
      ))
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) } finally { setLoading(false) }
  }

  if (!state || !data) return <div className="card"><div className="empty">正在连接本机服务…</div></div>
  const completion = data.weekActions.length === 0 ? 0 : Math.round((data.done.length / data.weekActions.length) * 100)
  const experiments = [
    ...data.principleExperiments.map((item) => ({ title: item.title, type: '原则', dueAt: item.reviewDueAt })),
    ...data.decisionExperiments.map((item) => ({ title: item.question, type: '决策', dueAt: item.reviewDueAt })),
  ]

  return <div className="review-page">
    {error && <div className="err">{error}</div>}
    <section className="card review-hero"><div><div className="action-timer-kicker">每周复盘</div><h2>看事实，再决定下周怎么改</h2><p>固定看行动、逾期、决策与原则实验、心情趋势；AI 叙事是可选的，并且只在你点击时生成。</p></div><div className="review-score"><strong>{completion}%</strong><span>本周行动完成</span></div></section>
    <div className="review-grid">
      <section className="card review-metric"><span>完成行动</span><strong>{data.done.length}<small> / {data.weekActions.length}</small></strong><p>本周创建或完成的行动</p></section>
      <section className="card review-metric"><span>逾期行动</span><strong>{data.overdue.length}</strong><p>每项都要做、延后、拆分或放弃</p></section>
      <section className="card review-metric"><span>原则实验</span><strong>{data.principleExperiments.length}</strong><p>到期时由你决定正式、修改或归档</p></section>
      <section className="card review-metric"><span>心情记录</span><strong>{data.checkins.length}</strong><p>只展示你主动打过的卡</p></section>
    </div>
    <section className="card review-detail-grid"><div><h3 className="card-title">逾期行动</h3>{data.overdue.length === 0 ? <div className="empty">没有逾期行动。</div> : data.overdue.map((a) => <div className="review-row" key={a.id}><strong>{a.title}</strong><span>{a.dueAt ? `${dayStr(a.dueAt)} 到期` : ''}</span></div>)}</div><div><h3 className="card-title">待复盘的实验</h3>{experiments.length === 0 ? <div className="empty">还没有实验。AI 建议需要先经过你的编辑与确认。</div> : experiments.map((item) => <div className="review-row" key={`${item.type}-${item.title}`}><strong>{item.title}</strong><span style={{ color: item.dueAt && item.dueAt < data.today ? 'var(--danger)' : undefined }}>{item.type} · {item.dueAt ? (item.dueAt < data.today ? `${dayStr(item.dueAt)} 已到期` : `${dayStr(item.dueAt)} 复盘`) : '未设复盘日'}</span><button className="btn btn-sm" onClick={() => onNav(item.type === '原则' ? 'principles' : 'journal')}>去复盘</button></div>)}</div></section>
    <section className="card review-ai"><div><h3 className="card-title">AI 周复盘叙事（可选）</h3><p className="card-hint">只会发送本页汇总的行动、实验与心情分数；不读取聊天记录，也不自动写入任何结论。</p></div>{isAiConfigured() ? <button className="btn btn-primary" disabled={loading} onClick={() => void runNarrative()}>{loading ? 'AI 正在整理…' : '生成本周叙事'}</button> : <span className="tag">未配置 AI</span>}{narrative && <div className="ai-box review-ai-copy">{narrative}</div>}</section>
    <section className="card"><h3 className="card-title">项目执行结果</h3><p className="card-hint">实际用时与结果来自完整计划；重新规划时AI会参考，不把估算当作事实。</p>{state.planner.metas.filter(m => m.feedback && m.feedback.createdAt >= data.today - 6 * 86400000).map(m => <div className="review-row" key={m.actionId}><div><strong>{state.actions.find(a => a.id === m.actionId)?.title ?? m.task.title}</strong><p style={{ whiteSpace: 'pre-wrap' }}>{m.feedback?.result}</p></div><span>实际累计{m.feedback?.minutes}分钟 / 计划{m.task.minutes}分钟</span><a className="btn btn-sm" href={`#project/${m.projectId}`}>查看计划</a></div>)}{!state.planner.metas.some(m => m.feedback && m.feedback.createdAt >= data.today - 6 * 86400000) && <p>本周尚未在计划页记录执行结果。</p>}</section>
    <p className="review-foot">本次数据截点：{fmtTime(capturedAt)}</p>
  </div>
}
