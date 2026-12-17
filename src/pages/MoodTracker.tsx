import { useMemo, useState } from 'react'
import { useServerState, write } from '../api'
import { aiChatJson, isAiConfigured } from '../ai'
import { dayStr, todayStr, type CheckIn } from '../db'
import EChart from '../components/EChart'
import MoodFace from '../components/MoodFace'
import MoodCompanion from '../components/MoodCompanion'
import { ArrowRight, Check, Flame, Fingerprint, Layers } from 'lucide-react'
import { companionAction, type CompanionResult } from '../lib/mood-companion'
import { zodiacByNumber, zodiacThumbUrl } from '../zodiac'
import './MoodTracker.css'
import { axisLabel, chartTheme, splitLine, tooltipStyle, useThemeVersion, vGrad } from '../chartTheme'
import { clampMood, MOOD_LABELS, type MoodScore } from '../mood'

const DAY_MS = 86_400_000
const WEEKDAY = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const ENERGY_LABELS: Record<MoodScore, string> = {
  1: '透支',
  2: '低电',
  3: '平稳',
  4: '充沛',
  5: '满格',
}

type WeekItem = {
  date: Date
  day: string
  weekday: string
  label: string
  checkin?: CheckIn
}

type Notice = { kind: 'ok' | 'error'; text: string } | null
type QuizStage = 'idle' | 'questions' | 'assessing' | 'result'

type AiMoodQuestions = {
  questions?: unknown
}

type AiMoodAssessment = {
  mood?: unknown
  energy?: unknown
  summary?: unknown
}

type MoodRecommendation = {
  mood: MoodScore
  energy: MoodScore
  summary: string
}

const AI_MOOD_QUESTION_SYSTEM = [
  '你是一个温和的日常状态自评引导员，不是医生或心理诊断工具。',
  '请只返回 JSON，格式：{"questions":["问题一","问题二","问题三"]}。',
  '生成恰好 3 个简短、开放、不带评判的问题，帮助用户回看今天的心情、精力和压力来源。',
  '不要询问身份、住址、联系方式等个人信息；不要作出诊断或危机判断。',
].join('\n')

const AI_MOOD_ASSESSMENT_SYSTEM = [
  '你是一个温和的日常状态自评助手，不是医生或心理诊断工具。',
  '根据用户刚刚回答的 3 个问题，建议一个心情和精力等级，均为 1 到 5 的整数。',
  '只返回 JSON，格式：{"mood":1到5的整数,"energy":1到5的整数,"summary":"不超过60字的温和解释"}。',
  'summary 只说明这是基于本轮回答的自评建议，不要诊断、贴标签或假装确定。',
  '如果用户提到立即的人身安全风险，summary 应优先建议联系可信任的人或当地紧急支持。',
].join('\n')

function mondayOfWeek(now: Date) {
  const start = new Date(now)
  start.setHours(12, 0, 0, 0)
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  return start
}

function makeWeek(now: Date): WeekItem[] {
  const start = mondayOfWeek(now)
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start.getTime() + index * DAY_MS)
    return {
      date,
      day: dayStr(date.getTime()),
      weekday: WEEKDAY[date.getDay()] ?? '',
      label: `${date.getMonth() + 1}/${date.getDate()}`,
    }
  })
}

function moodTone(score: number) {
  return `mood-tone-${clampMood(score)}`
}

function normalizeAiText(value: unknown, maxLength: number) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, maxLength) : ''
}

function parseAiQuestions(out: AiMoodQuestions): string[] {
  const questions = Array.isArray(out.questions)
    ? out.questions.map((question) => normalizeAiText(question, 80)).filter((question) => question.length >= 4)
    : []
  if (questions.length !== 3 || new Set(questions).size !== 3) {
    throw new Error('AI 没有返回 3 个有效问题，请重试')
  }
  return questions
}

function parseAiAssessment(out: AiMoodAssessment): MoodRecommendation {
  const mood = Number(out.mood)
  const energy = Number(out.energy)
  const summary = normalizeAiText(out.summary, 60)
  if (!Number.isInteger(mood) || mood < 1 || mood > 5 || !Number.isInteger(energy) || energy < 1 || energy > 5 || !summary) {
    throw new Error('AI 返回的状态建议不完整，请重试')
  }
  return { mood: mood as MoodScore, energy: energy as MoodScore, summary }
}

function moodColor(score: number, theme: ReturnType<typeof chartTheme>) {
  switch (clampMood(score)) {
    case 1:
      return theme.danger
    case 2:
      return theme.warn
    case 3:
      return theme.text3
    case 4:
      return theme.blue
    case 5:
      return theme.brand
  }
}

function EnergyBars({ score }: { score: number }) {
  const level = clampMood(score)
  return (
    <span className="energy-bars" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((bar) => (
        <span key={bar} className={bar <= level ? 'is-on' : undefined} />
      ))}
    </span>
  )
}

export default function MoodTracker({ onNav }: { onNav: (page: 'settings' | 'actions' | 'zodiac' | 'mbti') => void }) {
  const state = useServerState()
  useThemeVersion()
  const theme = chartTheme()
  const aiReady = isAiConfigured()
  const [moodDraft, setMoodDraft] = useState<number | null>(null)
  const [energyDraft, setEnergyDraft] = useState<number | null>(null)
  const [noteDraft, setNoteDraft] = useState<string | null>(null)
  const [focusDay, setFocusDay] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const [quizStage, setQuizStage] = useState<QuizStage>('idle')
  const [quizQuestions, setQuizQuestions] = useState<string[]>([])
  const [quizAnswers, setQuizAnswers] = useState(['', '', ''])
  const [quizIndex, setQuizIndex] = useState(0)
  const [quizResult, setQuizResult] = useState<MoodRecommendation | null>(null)
  const [quizLoading, setQuizLoading] = useState(false)
  const [quizError, setQuizError] = useState('')

  const today = todayStr()
  const checkins = state?.checkins
  const week = useMemo(() => makeWeek(new Date()), [])
  const todayCheckin = checkins?.find((item) => item.day === today)
  const mood = clampMood(moodDraft ?? todayCheckin?.mood ?? 3)
  const energy = clampMood(energyDraft ?? todayCheckin?.energy ?? 3)
  const note = noteDraft ?? todayCheckin?.note ?? ''
  const currentQuizQuestion = quizQuestions[quizIndex] ?? ''
  const currentQuizAnswer = quizAnswers[quizIndex] ?? ''

  const history = useMemo(() => {
    const byDay = new Map((checkins ?? []).map((item) => [item.day, item]))
    return week.map((item) => ({ ...item, checkin: byDay.get(item.day) }))
  }, [checkins, week])
  const focused = history.find((item) => item.day === focusDay) ?? history.find((item) => item.day === today) ?? history[0]!
  const todayPortrait = state?.portraits.find(p => p.day === today)
  const portraitMeta = zodiacByNumber(todayPortrait?.zodiac ?? 0)
  const snapshots = [...(state?.mbtiSnapshots ?? [])].sort((a, b) => b.createdAt - a.createdAt)
  const latestMbti = snapshots[0]
  const selfReport = [...(state?.mbtiSelfReports ?? [])].sort((a, b) => b.createdAt - a.createdAt)[0]
  const nextAction = state && todayCheckin ? companionAction(state, todayCheckin.energy) : undefined
  const weekRecords = history.filter((item) => item.checkin)
  const average = weekRecords.length
    ? (weekRecords.reduce((sum, item) => sum + (item.checkin?.mood ?? 0), 0) / weekRecords.length).toFixed(1)
    : null

  const rangeLabel = `${week[0]!.date.getMonth() + 1} 月 ${week[0]!.date.getDate()} 日 – ${week[6]!.date.getMonth() + 1} 月 ${week[6]!.date.getDate()} 日`
  const chartOption = useMemo(
    () => ({
      backgroundColor: 'transparent',
      tooltip: { ...tooltipStyle(theme), trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { top: 20, left: 12, right: 10, bottom: 28, containLabel: true },
      xAxis: {
        type: 'category',
        data: history.map((item) => item.label),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: theme.border } },
        axisLabel: axisLabel(theme),
      },
      yAxis: {
        type: 'value',
        min: 1,
        max: 5,
        interval: 1,
        axisTick: { show: false },
        axisLine: { show: false },
        axisLabel: {
          ...axisLabel(theme),
          formatter: (value: number) => MOOD_LABELS[clampMood(value)],
        },
        splitLine: splitLine(theme),
      },
      series: [
        {
          name: '心情',
          type: 'bar',
          barMaxWidth: 38,
          data: history.map((item) =>
            item.checkin
              ? {
                  value: item.checkin.mood,
                  itemStyle: { color: vGrad(moodColor(item.checkin.mood, theme), 0.9, 0.34), borderRadius: [8, 8, 0, 0] },
                }
              : '-',
          ),
        },
        {
          name: '精力', type: 'line', connectNulls: false, symbolSize: 7,
          lineStyle: { color: theme.brand, width: 2 }, itemStyle: { color: theme.brand },
          data: history.map(item => item.checkin?.energy ?? '-'),
        },
      ],
    }),
    [history, theme],
  )

  const save = async () => {
    if (saving) return
    if (todayStr() !== today) { setNotice({kind:'error',text:'日期已经变化，请刷新后记录新的一天。'}); return }
    setSaving(true)
    setNotice(null)
    try {
      await write({ kind: 'checkin.upsert', day: today, mood, energy, note: note.trim() || undefined })
      setMoodDraft(null)
      setEnergyDraft(null)
      setNoteDraft(null)
      setFocusDay(today)
      setNotice({ kind: 'ok', text: '今天的心情已记下。' })
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : '记录失败，请重试。' })
    } finally {
      setSaving(false)
    }
  }

  const startAiQuiz = async () => {
    if (!aiReady) {
      onNav('settings')
      return
    }
    setQuizLoading(true)
    setQuizStage('idle')
    setQuizError('')
    setQuizResult(null)
    try {
      const out = await aiChatJson<AiMoodQuestions>(AI_MOOD_QUESTION_SYSTEM, '请为我生成本轮日常状态自评的 3 个问题。')
      setQuizQuestions(parseAiQuestions(out))
      setQuizAnswers(['', '', ''])
      setQuizIndex(0)
      setQuizStage('questions')
    } catch (error) {
      setQuizError(error instanceof Error ? error.message : 'AI 出题失败，请重试。')
    } finally {
      setQuizLoading(false)
    }
  }

  const assessAiQuiz = async () => {
    if (quizAnswers.some((answer) => !answer.trim())) return
    setQuizLoading(true)
    setQuizStage('assessing')
    setQuizError('')
    try {
      const out = await aiChatJson<AiMoodAssessment>(
        AI_MOOD_ASSESSMENT_SYSTEM,
        JSON.stringify({ questions: quizQuestions, answers: quizAnswers.map((answer) => answer.trim()) }),
      )
      setQuizResult(parseAiAssessment(out))
      setQuizStage('result')
    } catch (error) {
      setQuizStage('questions')
      setQuizError(error instanceof Error ? error.message : 'AI 判断失败，请重试。')
    } finally {
      setQuizLoading(false)
    }
  }

  const applyAiRecommendation = () => {
    if (!quizResult) return
    setMoodDraft(quizResult.mood)
    setEnergyDraft(quizResult.energy)
    setQuizStage('idle')
    setQuizResult(null)
    setQuizError('')
    setNotice({ kind: 'ok', text: 'AI 建议已回填，请确认后再保存今天的心情。' })
  }

  const applyCompanion = (result: CompanionResult) => {
    setMoodDraft(result.mood); setEnergyDraft(result.energy); setNoteDraft(result.summary)
    setNotice({ kind: 'ok', text: '已回填 AI 建议，尚未保存。可以调整，再点保存。' })
  }
  const confirmCompanion = async (result: CompanionResult) => {
    if (saving) throw new Error('正在保存手动记录，请稍后再确认。')
    if (todayStr() !== today) throw new Error('日期已经变化，请刷新并重新分析今天。')
    setSaving(true)
    try {
      await write({ kind: 'checkin.upsert', day: today, mood: result.mood, energy: result.energy, note: result.summary })
      setMoodDraft(null); setEnergyDraft(null); setNoteDraft(null); setFocusDay(today)
      try {
        await write({ kind: 'portrait.save', day: today, zodiac: result.zodiac.number, evaluation: result.zodiac.evaluation, reason: result.zodiac.reason })
      } catch {
        throw new Error('今日状态已保存，但生肖画像未保存。请到生肖画像页重新分析；不会重复增加成长。')
      }
      setNotice({ kind: 'ok', text: '今日状态和生肖画像已保存。人格记录未改变。' })
    } finally { setSaving(false) }
  }

  return (
    <div className="mood-page">
      <header className="mood-page-head">
        <div>
          <h1>心情追踪</h1>
          <p>不止一个分数。让真实感受，连接今天的选择。</p>
        </div>
        <div className="mood-page-date">{state ? `本周已记录 ${weekRecords.length} 天` : '正在读取本机记录…'}</div>
      </header>

      {state ? <MoodCompanion state={state} day={today} mood={mood} energy={energy} onApply={applyCompanion} onConfirm={confirmCompanion} onSettings={() => onNav('settings')} /> : <p className="empty">正在读取本机状态，连接后才能记录或分析。</p>}

      <div className="mood-overview">
        <section className="mood-card mood-today-card" aria-labelledby="mood-today-title">
          <div>
            <h2 id="mood-today-title">快速记录</h2>
            <p className="mood-card-hint">不想聊也可以手动记录。{todayCheckin ? '今日已有记录，可更新。' : '今天尚未保存。'}</p>
          </div>
          <div className={`mood-current-face ${moodTone(mood)}`}>
            <MoodFace score={mood} />
          </div>
          <strong className="mood-current-label">{MOOD_LABELS[mood]} <small>{moodDraft != null || energyDraft != null || noteDraft != null ? '待保存' : todayCheckin ? '已保存' : '表单默认值 · 未记录'}</small></strong>
          {todayCheckin?.note && (
            <p className="mood-note-quote">“{todayCheckin.note}”</p>
          )}

          <div className="mood-ai-entry">
            <div className="mood-ai-entry-head">
              <strong>不确定怎么选？</strong>
              <span>AI 小问答</span>
            </div>
            <p>让 AI 用 3 个问题帮你回看此刻状态。</p>
            <button
              type="button"
              className="btn btn-sm mood-ai-trigger"
              onClick={() => void startAiQuiz()}
              disabled={quizLoading}
              title={aiReady ? '本轮回答会发送给你在设置中配置的 AI 服务' : '先在设置中配置 AI 接口'}
            >
              {quizLoading && quizStage === 'idle' ? 'AI 正在出题…' : aiReady ? 'AI 问我 3 个问题' : '先配置 AI'}
            </button>
            {!aiReady && <p className="mood-ai-privacy">配置后才会启用；不会自动保存记录。</p>}
          </div>

          {quizStage === 'questions' && currentQuizQuestion && (
            <div className="mood-ai-panel" aria-live="polite">
              <div className="mood-ai-panel-head">
                <span>AI 状态小问答</span>
                <strong>{quizIndex + 1} / {quizQuestions.length}</strong>
              </div>
              <p className="mood-ai-question">{currentQuizQuestion}</p>
              <label className="mood-ai-answer">
                <span>你的回答</span>
                <textarea
                  value={currentQuizAnswer}
                  maxLength={160}
                  rows={3}
                  placeholder="写几句真实感受就好"
                  onChange={(event) => setQuizAnswers((answers) => answers.map((answer, index) => (index === quizIndex ? event.target.value : answer)))}
                />
              </label>
              <div className="mood-ai-actions">
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setQuizStage('idle')}>收起</button>
                {quizIndex > 0 && <button type="button" className="btn btn-sm" onClick={() => setQuizIndex((index) => index - 1)}>上一个</button>}
                {quizIndex === quizQuestions.length - 1 ? (
                  <button type="button" className="btn btn-sm btn-primary" disabled={!currentQuizAnswer.trim() || quizLoading} onClick={() => void assessAiQuiz()}>
                    {quizLoading ? 'AI 判断中…' : '判断我的状态'}
                  </button>
                ) : (
                  <button type="button" className="btn btn-sm btn-primary" disabled={!currentQuizAnswer.trim()} onClick={() => setQuizIndex((index) => index + 1)}>
                    下一题
                  </button>
                )}
              </div>
              <p className="mood-ai-privacy">仅发送本轮回答；这是日常自评，不是诊断。</p>
            </div>
          )}

          {quizStage === 'assessing' && (
            <div className="mood-ai-panel mood-ai-loading" aria-live="polite">AI 正在整理你的回答…</div>
          )}

          {quizStage === 'result' && quizResult && (
            <div className="mood-ai-panel mood-ai-result" aria-live="polite">
              <div className="mood-ai-panel-head">
                <span>AI 的自评建议</span>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => void startAiQuiz()} disabled={quizLoading}>换一组</button>
              </div>
              <div className="mood-ai-result-scores">
                <span><MoodFace score={quizResult.mood} className={moodTone(quizResult.mood)} />{MOOD_LABELS[quizResult.mood]}</span>
                <span><EnergyBars score={quizResult.energy} />{ENERGY_LABELS[quizResult.energy]}</span>
              </div>
              <p className="mood-ai-summary">{quizResult.summary}</p>
              <button type="button" className="btn btn-sm btn-primary mood-ai-apply" onClick={applyAiRecommendation}>
                应用到表单
              </button>
              <p className="mood-ai-privacy">应用后仍需你确认并点“更新今天心情”才会保存。</p>
            </div>
          )}

          {quizError && <p className="mood-ai-error" role="status">{quizError}</p>}

          <div className="mood-picker" role="group" aria-label="选择今天的心情">
            {([1, 2, 3, 4, 5] as MoodScore[]).map((score) => (
              <button
                key={score}
                type="button"
                className={`${moodTone(score)}${mood === score ? ' active' : ''}`}
                aria-label={`${MOOD_LABELS[score]} ${score}/5`}
                aria-pressed={mood === score}
                onClick={() => {
                  setMoodDraft(score)
                  setNotice(null)
                }}
              >
                <MoodFace score={score} />
              </button>
            ))}
          </div>

          <div className="mood-energy" role="group" aria-label="选择今天的精力">
            <div className="mood-energy-head">
              <span>精力</span>
              <strong>{ENERGY_LABELS[energy]}</strong>
            </div>
            <div className="mood-energy-options">
              {([1, 2, 3, 4, 5] as MoodScore[]).map((score) => (
                <button
                  key={score}
                  type="button"
                  className={energy === score ? 'active' : ''}
                  aria-label={`精力 ${ENERGY_LABELS[score]} ${score}/5`}
                  aria-pressed={energy === score}
                  onClick={() => {
                    setEnergyDraft(score)
                    setNotice(null)
                  }}
                >
                  <EnergyBars score={score} />
                  <span className="energy-option-label">{ENERGY_LABELS[score]}</span>
                </button>
              ))}
            </div>
          </div>

          <label className="mood-note-label">
            <span>一句话（可选）</span>
            <textarea value={note} maxLength={100} rows={2} placeholder="今天怎么样？" onChange={(event) => setNoteDraft(event.target.value)} />
          </label>
          <button type="button" className="btn btn-primary mood-save" onClick={() => void save()} disabled={saving || !state}>
            {saving ? '记录中…' : todayCheckin ? '更新今天心情' : '记录今天心情'}
          </button>
          {notice && <p className={`mood-notice ${notice.kind}`} role="status">{notice.text}</p>}
        </section>

        <section className="mood-card mood-week-card" aria-labelledby="mood-week-title">
          <div className="mood-section-head">
            <div>
              <h2 id="mood-week-title">本周心情趋势</h2>
              <p className="mood-card-hint">这一周的你，过得怎么样？</p>
            </div>
            <span className="mood-range">{rangeLabel}</span>
          </div>
          <div className="mood-week-scroller">
            <div className="mood-week-days" role="list" aria-label="本周打卡记录">
              {history.map((item) => {
                const score = item.checkin?.mood
                const energyScore = clampMood(item.checkin?.energy ?? 3)
                const selected = focused.day === item.day
                const isToday = item.day === today
                return (
                  <button
                    key={item.day}
                    type="button"
                    className={`mood-week-day${selected ? ' active' : ''}${score ? ` ${moodTone(score)}` : ' empty'}`}
                    aria-label={score ? `${item.weekday} ${item.label}，${MOOD_LABELS[clampMood(score)]} ${score}/5，精力 ${ENERGY_LABELS[energyScore]} ${energyScore}/5` : `${item.weekday} ${item.label}，未记录`}
                    aria-pressed={selected}
                    onClick={() => setFocusDay(item.day)}
                  >
                    {isToday && <span className="mood-today-mark">今天</span>}
                    <span className="mood-week-face">{score ? <MoodFace score={score} /> : '—'}</span>
                    <span className="mood-week-weekday">{item.weekday}</span>
                    <span className="mood-week-date">{item.label}</span>
                    <span className="mood-week-label">{score ? MOOD_LABELS[clampMood(score)] : '未记录'}</span>
                    {score && (
                      <span className="mood-week-energy" aria-hidden="true">
                        <span>精力</span>
                        <EnergyBars score={energyScore} />
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="mood-week-summary">
            {average ? `本周已记录 ${weekRecords.length} 天，平均心情 ${average}/5。` : '这一周还没有心情记录，先从今天开始。'}
          </div>
          {focused.checkin?.note && (
            <p className="mood-focused-note">{focused.weekday} {focused.label} 的留言：{focused.checkin.note}</p>
          )}
          <div className="mood-week-chart">
            <div className="mood-chart-legend"><span>柱形 · 心情</span><span>折线 · 精力</span></div>
            {weekRecords.length > 0 ? <EChart option={chartOption} height={220} /> : <div className="mood-week-empty"><Layers size={28} /><strong>给这一周留下第一个瞬间</strong><p>保存后，这里会同时展现心情和精力。空白不会被当作 0 分。</p></div>}
          </div>
        </section>
      </div>
      <section className="mood-connections" aria-label="让状态连接生活">
        <article className="mood-connection"><h2><Flame size={20} /> 合适的下一步</h2><strong>{nextAction?.title ?? (todayCheckin ? '暂没有匹配的小行动' : '先留下今天的状态')}</strong><p>{nextAction ? `按已保存精力筛选 · ${nextAction.minutes} 分钟 · ${nextAction.energy}精力。依赖已满足，项目可进行；地点请在行动池确认。` : todayCheckin ? '可开始的行动里，没有 30 分钟内且符合当前精力的任务。休息也可以是下一步。' : '行动建议只看已保存的精力，不会被未确认的 AI 结果改变。'}</p><button className="btn" onClick={() => onNav('actions')}>进入行动池 <ArrowRight size={16} /></button></article>
        <article className="mood-connection mood-zodiac-connection"><h2><Layers size={20} /> 今日生肖画像</h2>{todayPortrait && portraitMeta ? <div className="mood-portrait-summary"><img src={zodiacThumbUrl(todayPortrait.zodiac)} alt={portraitMeta.name + '闪卡'} loading="lazy" /><div><strong>{portraitMeta.name} · {portraitMeta.technique}</strong><p>{todayPortrait.evaluation}</p></div></div> : <><strong>十二种特质，不限于五档心情</strong><p>让精灵结合描述与行为给出暂时解读，确认后这里才会展示今天的画像。</p></>}<p className="mood-source-note">画像是一次分析的快照；更新状态后可重新分析。</p><button className="btn" onClick={() => onNav('zodiac')}>查看画像与闪卡 <ArrowRight size={16} /></button></article>
        <article className="mood-connection"><h2><Fingerprint size={20} /> 人格变化</h2><strong>{latestMbti ? `${latestMbti.type} → ${latestMbti.targetType}` : selfReport ? `你的自述：${selfReport.mbtiType}` : '先说说你认同的人格类型'}</strong><p>{latestMbti?.summary ?? '以自述、原则库与决策记录分析行为倾向，不用一天的心情推断人格。'}</p>{latestMbti && <p className="mood-source-note"><Check size={14} /> 最近分析：{dayStr(latestMbti.createdAt)} · 不是今日情绪评分</p>}<button className="btn" onClick={() => onNav('mbti')}>查看变化与证据 <ArrowRight size={16} /></button></article>
      </section>
    </div>
  )
}
