import { useMemo, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { useServerState, write } from '../api'
import { aiChatJson, isAiConfigured } from '../ai'
import { dayStr, fmtTime, todayStr, type ZodiacPortrait } from '../db'
import { ZODIACS, zodiacByNumber, zodiacCardUrl, zodiacThumbUrl } from '../zodiac'
import './zodiac-overview.css'

/**
 * 生肖画像页。
 * 今日打卡后，由用户点按钮触发 AI 分析：根据今日状态 + 今日决策池/行动，
 * 从 12 个生肖性格里选出今天最像的一个，左卡右评，结果按天落库。
 */

interface AiPortraitOut {
  number?: unknown
  zodiac?: unknown
  evaluation?: unknown
  reason?: unknown
}

/** 模型可能把生肖编号给成字符串或直接给名字，都尽量归一到 1-12 */
function parseZodiacNumber(out: AiPortraitOut): number {
  const raw = out.number ?? out.zodiac
  const n = Number(raw)
  if (Number.isInteger(n) && n >= 1 && n <= 12) return n
  if (typeof raw === 'string') {
    const hit = ZODIACS.find((z) => raw.includes(z.name))
    if (hit) return hit.number
  }
  throw new Error('AI 没有返回有效的生肖编号，请重试')
}

function buildPrompt(): string {
  const defs = ZODIACS.map(
    (z) => `${String(z.number).padStart(2, '0')} ${z.name}（${z.technique}）「${z.tagline}」：${z.personality}`,
  ).join('\n')
  return [
    '你是「人生系统」的生肖画像师。根据用户今天的打卡状态与行为记录，从下面 12 个生肖性格中选出最契合今天的一个，并给出对今天的评价。',
    '',
    '十二生肖性格定义：',
    defs,
    '',
    '只返回一个 JSON 对象，格式：{"number": 1到12的整数, "evaluation": "...", "reason": "..."}',
    '要求：',
    '- evaluation 是对今天的总评：80-150 字，以「今天的你」开头，概括状态与行为，指出一个亮点和一个提醒，语气平实友好、不说教。',
    '- reason 是入选理由：60-120 字，把用户今天的具体行为对应到这个生肖的性格特质，必须引用真实记录，不要泛泛而谈。',
    '- 不要输出 JSON 以外的任何内容，不要解释选择过程。',
  ].join('\n')
}

export default function Zodiac({ onNav, onOpenGallery }: { onNav: (p: 'mood' | 'settings') => void; onOpenGallery: () => void }) {
  const state = useServerState()
  const today = todayStr()
  const aiReady = isAiConfigured()

  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')

  const portraits = useMemo(() => state?.portraits ?? [], [state])
  const todayCheck = useMemo(() => state?.checkins.find((c) => c.day === today), [state, today])
  const todayPortrait = useMemo(() => portraits.find((p) => p.day === today), [portraits, today])

  /** 舞台上正展示的画像：默认今天的，其次最新的一张 */
  const viewing: ZodiacPortrait | null = useMemo(
    () => portraits.find((p) => p.day === selectedDay) ?? todayPortrait ?? portraits[0] ?? null,
    [portraits, selectedDay, todayPortrait],
  )
  const viewingMeta = zodiacByNumber(viewing?.zodiac ?? 0)

  /** 今日素材统计：既给 AI 做输入，也展示在按钮旁让用户知道分析基于什么 */
  const todayData = useMemo(() => {
    if (!state) return { decisions: [], doneActions: [], todoLeft: 0 }
    const decisions = state.decisions.filter((d) => dayStr(d.createdAt) === today)
    const doneActions = state.actions.filter(
      (a) => a.status === 'done' && a.doneAt != null && dayStr(a.doneAt) === today,
    )
    return { decisions, doneActions, todoLeft: state.counts.actionsTodo }
  }, [state, today])

  const analyze = async () => {
    if (!state || !todayCheck) return
    setLoading(true)
    setErr('')
    try {
      const pmap = new Map(state.principles.map((p) => [p.id as number, p.title]))
      const lines: string[] = [
        `今日打卡：心情 ${todayCheck.mood}/5，精力 ${todayCheck.energy}/5` +
          (todayCheck.note ? `，备注「${todayCheck.note}」` : '，无备注'),
        '',
        `今日决策（${todayData.decisions.length} 条）：`,
      ]
      if (todayData.decisions.length === 0) lines.push('- （今天还没有做决策）')
      for (const d of todayData.decisions) {
        const ps = d.principleIds.map((id) => pmap.get(id)).filter(Boolean).join('、')
        lines.push(
          `- [${d.category}]「${d.question}」→ 决定${d.conclusion}` +
            (d.reason ? `；理由：${d.reason}` : '') +
            (ps ? `；依据原则：${ps}` : ''),
        )
      }
      lines.push('', `今日完成行动（${todayData.doneActions.length} 项）：`)
      if (todayData.doneActions.length === 0) lines.push('- （今天还没有完成行动）')
      for (const a of todayData.doneActions) lines.push(`- ${a.title}（约 ${a.minutes} 分钟）`)
      lines.push('', `行动池里还有 ${todayData.todoLeft} 件待办。`, '', '请选出今天最像的生肖，并给出评价。')

      const out = await aiChatJson<AiPortraitOut>(buildPrompt(), lines.join('\n'))
      const number = parseZodiacNumber(out)
      const evaluation = typeof out.evaluation === 'string' ? out.evaluation.trim() : ''
      const reason = typeof out.reason === 'string' ? out.reason.trim() : ''
      if (!evaluation || !reason) throw new Error('AI 返回的内容不完整，请重试')

      await write({ kind: 'portrait.save', day: today, zodiac: number, evaluation, reason })
      setSelectedDay(today)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  if (!state) {
    return (
      <div className="card">
        <div className="empty">正在连接本机服务… 若一直停留在此，请确认已启动（npm run dev）。</div>
      </div>
    )
  }

  return (
    <>
      {err && <div className="err">{err}</div>}

      {/* 今日操作区 */}
      <div className="card tip-card">
        <div className="tip-row" style={{ flexWrap: 'wrap' }}>
          <span className="tip-badge">今日画像</span>
          <p className="tip-text">
            {!todayCheck
              ? '今天还没打卡。先在心情追踪记录心情和精力，生肖画像才有状态依据。'
              : `今日已打卡（心情 ${todayCheck.mood} · 精力 ${todayCheck.energy}），素材：${todayData.decisions.length} 条决策 · ${todayData.doneActions.length} 项已完成行动。`}
          </p>
          {!todayCheck ? (
            <button className="btn btn-primary btn-sm" onClick={() => onNav('mood')}>
              去打卡
            </button>
          ) : !aiReady ? (
            <button className="btn btn-sm" onClick={() => onNav('settings')} title="先在「设置」页配置 AI 接口">
              配置 AI 后可用
            </button>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={() => void analyze()} disabled={loading}>
              {loading && <span className="spin" />}
              {loading ? '分析中…' : todayPortrait ? '重新分析今天' : '分析今天的我'}
            </button>
          )}
        </div>
      </div>

      <section className="card zodiac-gallery-entry" aria-labelledby="zodiac-gallery-entry-title">
          <div>
            <h3 id="zodiac-gallery-entry-title" className="card-title">十二灵曜 · 闪卡馆</h3>
            <p>12 张闪卡，独立展台浏览原卡面、全息效果与性格介绍。</p>
          </div>
          <button className="btn btn-primary" onClick={onOpenGallery}>进入闪卡馆 <ArrowRight size={18} aria-hidden="true" /></button>
      </section>

      {/* 画像舞台仅展示真实 AI 结果；典藏浏览移到独立页 */}
      {viewingMeta ? (
        <div className="zodiac-stage">
          <div className="card zodiac-card-frame">
            <iframe
              key={viewingMeta.number}
              src={zodiacCardUrl(viewingMeta.number)}
              title={`${viewingMeta.name}全息闪卡`}
              className="zodiac-iframe"
            />
            <div className="zodiac-frame-caption">
              全息卡可拖动旋转、切换正反面与材质 · 来自十二灵曜典藏
            </div>
          </div>

          <div className="card zodiac-verdict">
            <div className="zodiac-head">
              <span className="tip-badge">{viewing?.day === today ? '今日生肖' : viewing?.day}</span>
              <h3 className="zodiac-name">
                {viewingMeta.name}
                <span className="zodiac-technique">{viewingMeta.technique}</span>
              </h3>
              <p className="zodiac-tagline">「{viewingMeta.tagline}」</p>
            </div>

            {viewing && <>
            <div className="zodiac-section">
              <div className="ai-box-label">今日总评</div>
              <p className="zodiac-text">{viewing.evaluation}</p>
            </div>

            <div className="zodiac-section">
              <div className="ai-box-label" style={{ color: 'var(--brand-text)' }}>
                为什么是{viewingMeta.name}
              </div>
              <p className="zodiac-text">{viewing.reason}</p>
            </div>

            <div className="zodiac-meta">生成于 {fmtTime(viewing.createdAt)} · 结果已存入本机 SQLite</div>
            </>}
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="empty" style={{ padding: '60px 0' }}>
            还没有生肖画像。完成今日打卡后，点上方「分析今天的我」，看看今天的你最像哪个生肖。
          </div>
        </div>
      )}

      {/* 历史画像 */}
      {portraits.length > 0 && (
        <div className="card">
          <h3 className="card-title">历史画像（{portraits.length}）</h3>
          <div className="zodiac-history">
            {portraits.map((p) => {
              const meta = zodiacByNumber(p.zodiac)
              if (!meta) return null
              const active = viewing?.day === p.day
              return (
                <button
                  key={p.day}
                  className={`zodiac-history-item${active ? ' active' : ''}`}
                  onClick={() => setSelectedDay(p.day)}
                  aria-pressed={active}
                  title={`查看 ${p.day} 的画像`}
                >
                  <img src={zodiacThumbUrl(p.zodiac)} alt={`${meta.name}卡面`} loading="lazy" />
                  <span className="zodiac-history-day">{p.day.slice(5)}</span>
                  <span className="zodiac-history-name">{meta.name}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}
