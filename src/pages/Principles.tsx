import { useMemo, useState } from 'react'
import { CATEGORIES, dayStr, type Category, type Principle } from '../db'
import { useServerState, write } from '../api'
import { aiChat, isAiConfigured } from '../ai'

function readMbtiDraft(): { title: string; detail: string; evidence: string[]; reviewDays: number } | null {
  try {
    const raw = sessionStorage.getItem('life-os-principle-draft')
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<{ title: string; detail: string; evidence: string[]; reviewDays: number }>
    if (!value.title || !value.detail) return null
    return { title: value.title, detail: value.detail, evidence: Array.isArray(value.evidence) ? value.evidence.filter((item): item is string => typeof item === 'string') : [], reviewDays: Math.min(90, Math.max(3, Number(value.reviewDays) || 14)) }
  } catch { return null }
}

/** 内置每日一句：按天轮换，不配 AI 也有内容。全部一句话、今天就能做。 */
const DAILY_TIPS = [
  '起床后先喝一杯温水，再碰手机。',
  '把最重要的事安排在精力最好的两小时。',
  '开工前写下今天唯一必须完成的一件事。',
  '久坐一小时就站起来走三分钟。',
  '睡前把明天要用的东西放到门口。',
  '吃饭时不看屏幕，认真嚼前十口。',
  '想要买东西时，先放进购物车等 48 小时。',
  '每天留十分钟，什么都不安排。',
  '回消息前先想：这件事值得打断我吗。',
  '晚上比昨天早睡十五分钟就是胜利。',
  '把「等会儿再说」换成「现在做两分钟」。',
  '出门晒十分钟太阳，比咖啡更提神。',
  '一周给一位久未联系的人发句问候。',
  '做完一件小事就划掉它，别攒着。',
  '情绪激动时，任何决定都先过夜。',
  '桌面只留当前任务相关的东西。',
  '每天记一笔账，哪怕只是一杯奶茶。',
  '阅读二十页书，替代睡前刷短视频。',
  '对别人说不之前，不需要写检讨书。',
  '周末留半天完全不回工作消息。',
  '把大目标切成今天能完成的最小一步。',
]

/** 按日期确定轮换：同一天打开多次都是同一句 */
function dailyTip(): string {
  return DAILY_TIPS[Math.floor(Date.now() / 86400000) % DAILY_TIPS.length]
}

export default function Principles() {
  const state = useServerState()
  // 使用次数多的排前面，其次新的在前
  const principles = useMemo(
    () => (state?.principles ?? []).slice().sort((a, b) => b.usageCount - a.usageCount || b.createdAt - a.createdAt),
    [state],
  )
  const [incomingDraft] = useState(readMbtiDraft)
  const [title, setTitle] = useState(() => incomingDraft?.title ?? '')
  const [category, setCategory] = useState<Category>('通用')
  const [note, setNote] = useState(() => incomingDraft?.detail ?? '')
  const [lifecycleStatus, setLifecycleStatus] = useState<'draft' | 'experiment' | 'formal'>(() => incomingDraft ? 'draft' : 'formal')
  const [reviewDays, setReviewDays] = useState(() => incomingDraft?.reviewDays ?? 14)
  const [saved, setSaved] = useState(false)
  const [opErr, setOpErr] = useState('')
  const [tip, setTip] = useState(dailyTip)
  const [tipLoading, setTipLoading] = useState(false)
  const [tipErr, setTipErr] = useState('')
  const aiReady = isAiConfigured()

  /** AI 生成个性化一句：喂用户自己的原则当上下文，严格限制一句话 */
  const genTip = async () => {
    setTipLoading(true)
    setTipErr('')
    try {
      const mine = principles.slice(0, 5).map((p) => p.title).join('；')
      const out = await aiChat(
        '你是习惯教练。只输出一句话的好习惯或建议：不超过 30 字，具体到今天就能执行，不要解释、不要编号、不要换行。',
        `用户的处事原则：${mine || '（暂无）'}。结合它们给一条今天就能做的小建议。`,
      )
      const one = (out.split('\n').map((s) => s.trim()).filter(Boolean)[0] ?? '')
        .replace(/^[-*•\d.、\s]+/, '')
        .slice(0, 60)
      if (one) setTip(one)
    } catch (e) {
      setTipErr(e instanceof Error ? e.message : String(e))
    } finally {
      setTipLoading(false)
    }
  }

  const add = async () => {
    const t = title.trim()
    if (!t) return
    try {
      await write({ kind: 'principle.add', title: t, category, note: note.trim() || undefined, evidenceText: incomingDraft?.evidence.join('；'), lifecycleStatus, reviewDueAt: lifecycleStatus === 'formal' ? undefined : Date.now() + reviewDays * 86400000 })
    } catch (e) {
      setOpErr(e instanceof Error ? e.message : String(e))
      return
    }
    setTitle('')
    setNote('')
    setLifecycleStatus('formal')
    if (incomingDraft) sessionStorage.removeItem('life-os-principle-draft')
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const remove = (id: number | undefined) => {
    if (id !== undefined)
      write({ kind: 'principle.delete', id }).catch((e) => setOpErr(e instanceof Error ? e.message : String(e)))
  }

  /** 实验复盘处置：转正式 / 归档 / 顺延 7 天。整行回写，其余字段保持用户原样 */
  const review = (p: Principle, action: 'formal' | 'archive' | 'extend') => {
    if (p.id === undefined) return
    write({
      kind: 'principle.update',
      id: p.id,
      title: p.title,
      category: p.category,
      note: p.note,
      triggerText: p.triggerText,
      actionText: p.actionText,
      boundaryText: p.boundaryText,
      evidenceText: p.evidenceText,
      successCriteria: p.successCriteria,
      lifecycleStatus: action === 'formal' ? 'formal' : action === 'archive' ? 'archived' : p.lifecycleStatus,
      reviewDueAt: action === 'extend' ? Date.now() + 7 * 86400000 : undefined,
      aiConclusion: p.aiConclusion,
    }).catch((e) => setOpErr(e instanceof Error ? e.message : String(e)))
  }

  const list = principles

  if (!state) {
    return (
      <div className="card">
        <div className="empty">正在连接本机服务… 若一直停留在此，请确认已启动（npm run dev）。</div>
      </div>
    )
  }

  return (
    <>
      {saved && <div className="ok">已保存到原则库。</div>}
      {opErr && <div className="err">{opErr}</div>}

      <div className="card tip-card">
        <div className="tip-row">
          <span className="tip-badge">今日一句</span>
          <p className="tip-text">{tip}</p>
          <button
            className="btn btn-sm"
            onClick={() => void genTip()}
            disabled={tipLoading || !aiReady}
            title={aiReady ? '让 AI 结合你的原则生成一条' : '先在「设置」页配置 AI 接口'}
          >
            {tipLoading && <span className="spin" />}
            {tipLoading ? '生成中…' : 'AI 换一条'}
          </button>
        </div>
        {tipErr && <div className="err">{tipErr}</div>}
      </div>

      <div className="card">
        <h3 className="card-title">{incomingDraft ? 'AI 行为实验草稿（请先编辑再确认）' : '新增原则'}</h3>
        <p className="card-hint">原则库是你的规则数据库：决策台只引用已经确认的正式规则。AI 草稿需要你手动编辑和保存。</p>
        <div className="field-row" style={{ gridTemplateColumns: '1fr 120px' }}>
          <div>
            <label className="field">原则内容</label>
            <input
              type="text"
              value={title}
              placeholder="例如：超过 ¥500 的非必需消费，先冷静 48 小时"
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
            />
          </div>
          <div>
            <label className="field">分类</label>
            <select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field-row">
          <div>
            <label className="field">补充说明（可选）</label>
            <input
              type="text"
              value={note}
              placeholder="这条原则的来历或适用场景"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>
        <div className="field-row" style={{ gridTemplateColumns: '180px 180px' }}>
          <div><label className="field">生命周期</label><select value={lifecycleStatus} onChange={(event) => setLifecycleStatus(event.target.value as 'draft' | 'experiment' | 'formal')}><option value="draft">草稿 · 还不启用</option><option value="experiment">实验中 · 到期复盘</option><option value="formal">正式 · 可被决策引用</option></select></div>
          {lifecycleStatus !== 'formal' && <div><label className="field">建议复盘</label><select value={reviewDays} onChange={(event) => setReviewDays(Number(event.target.value))}>{[3, 7, 14, 30, 60, 90].map((days) => <option key={days} value={days}>{days} 天后</option>)}</select></div>}
        </div>
        <button className="btn btn-primary" onClick={add} disabled={!title.trim()}>
          {lifecycleStatus === 'draft' ? '保存为可编辑草稿' : '确认写入原则库'}
        </button>
      </div>

      <div className="card">
        <h3 className="card-title">原则库（{list.length}）</h3>
        {list.length === 0 ? (
          <div className="empty">还没有原则，从上面添加第一条吧。</div>
        ) : (
          list.map((p) => (
            <div className="p-item" key={p.id}>
              <div className="p-body">
                <div className="p-title">{p.title}</div>
                <div className="p-meta">
                  <span className="tag" style={{ marginRight: 8 }}>
                    {p.category}
                  </span>
                  <span className="tag" style={{ marginRight: 8 }}>{p.lifecycleStatus === 'formal' ? '正式' : p.lifecycleStatus === 'experiment' ? '实验中' : p.lifecycleStatus === 'draft' ? '草稿' : '归档'}</span>
                  已在 {p.usageCount} 次决策中使用
                  {p.note ? ` · ${p.note}` : ''}
                </div>
                {(p.lifecycleStatus === 'draft' || p.lifecycleStatus === 'experiment') && (
                  <div className="p-meta" style={{ marginTop: 6 }}>
                    {p.reviewDueAt ? (
                      p.reviewDueAt < Date.now()
                        ? <span style={{ color: 'var(--danger)' }}>复盘已到期（{dayStr(p.reviewDueAt)}）</span>
                        : <span>{dayStr(p.reviewDueAt)} 复盘</span>
                    ) : (
                      <span>未设复盘日</span>
                    )}
                    <span style={{ display: 'inline-flex', gap: 6, marginLeft: 10 }}>
                      <button className="btn btn-sm" onClick={() => review(p, 'formal')}>转正式</button>
                      <button className="btn btn-sm" onClick={() => review(p, 'extend')}>顺延7天</button>
                      <button className="btn-danger-ghost btn btn-sm" onClick={() => review(p, 'archive')}>归档</button>
                    </span>
                  </div>
                )}
              </div>
              <button className="btn-danger-ghost btn btn-sm" onClick={() => remove(p.id)}>
                删除
              </button>
            </div>
          ))
        )}
      </div>
    </>
  )
}
