import { useMemo, useState } from 'react'
import {
  CATEGORIES,
  fmtTime,
  type Category,
  type WeightedItem,
} from '../db'
import { useServerState, write } from '../api'
import { aiChatJson, isAiConfigured } from '../ai'
import { DECISION_ADVICE_SYSTEM, decisionPrinciples, normalizeDecisionAdvice, parseDecisionDraft } from '../lib/decision-policy'

type Step = 1 | 2 | 3 | 4

const STEP_LABELS = ['描述问题', '对照原则', '权衡利弊', '得出结论']

/** AI 从原则库里挑中的一条，附一句「为什么适用于这件事」 */
interface MatchHit {
  id: number
  why: string
}

/** AI 认为库里缺的角度，可一键收进原则库 */
interface MatchSuggestion {
  title: string
  category: Category
  why: string
}

interface MatchResult {
  matched: MatchHit[]
  suggested: MatchSuggestion[]
  /** 适用原则之间方向冲突时的一句话提醒 */
  tension: string
  /** 原则库完全覆盖不到这类问题时的缺口说明 */
  missing: string
}

const MATCH_SYSTEM = `你是个人决策参谋。用户给你一个正在纠结的具体问题，以及 TA 自己写的原则库。
你的任务是从原则库里挑出真正适用于这件事的原则，并判断库里有没有缺口。

只输出 JSON，不要解释、不要 Markdown 代码块，格式：
{
  "matched": [{ "id": 原则id, "why": "这条为什么适用于这件事，20字以内" }],
  "suggested": [{ "title": "建议新增的原则，一句话", "category": "消费|工作|人际|健康|学习|通用", "why": "为什么库里缺这条，20字以内" }],
  "tension": "适用原则之间方向冲突时，一句话点明；没有就填空字符串",
  "missing": "原则库覆盖不到这类问题时，一句话说明缺口；覆盖到了就填空字符串"
}

硬性要求：
- matched 的 id 必须来自给定原则库，不能编造，最多 4 条。宁缺毋滥，不适用就不要选。
- suggested 最多 2 条，必须是库里确实没有的角度，别重复库里已有的意思；如果库里已经覆盖，就给空数组。
- why 要针对这个具体问题，不要写放之四海皆准的套话。
- 全部用中文。`

/** AI 返回的字段可能是任何类型，统一收成字符串 */
function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

function readMbtiDraft() { return parseDecisionDraft(sessionStorage.getItem('life-os-decision-draft')) }

function WeightEditor({
  items,
  onChange,
  positive,
}: {
  items: WeightedItem[]
  onChange: (items: WeightedItem[]) => void
  positive: boolean
}) {
  const [text, setText] = useState('')
  const [weight, setWeight] = useState(3)

  const add = () => {
    const t = text.trim()
    if (!t) return
    onChange([...items, { text: t, weight }])
    setText('')
    setWeight(3)
  }

  const remove = (i: number) => onChange(items.filter((_, idx) => idx !== i))

  return (
    <div>
      <div className="pc-list">
        {items.length === 0 && <div className="empty" style={{ padding: '12px 0' }}>暂无内容</div>}
        {items.map((it, i) => (
          <div className="pc-item" key={i}>
            <span className="pc-score" style={{ color: positive ? 'var(--brand)' : 'var(--danger)' }}>
              {it.weight}
            </span>
            <span className="pc-text">{it.text}</span>
            <button className="btn-danger-ghost btn btn-sm" onClick={() => remove(i)}>
              移除
            </button>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          type="text"
          style={{ flex: 1 }}
          value={text}
          placeholder={positive ? '做的理由…' : '不做的理由…'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <select
          style={{ width: 76 }}
          value={weight}
          onChange={(e) => setWeight(Number(e.target.value))}
        >
          {[1, 2, 3, 4, 5].map((w) => (
            <option key={w} value={w}>
              权重{w}
            </option>
          ))}
        </select>
        <button className="btn" onClick={add} disabled={!text.trim()}>
          添加
        </button>
      </div>
    </div>
  )
}

export default function Decision() {
  const state = useServerState()
  const principles = useMemo(() => state?.principles ?? [], [state])
  const [mbtiDraft, setMbtiDraft] = useState(readMbtiDraft)
  const [includeExperiments, setIncludeExperiments] = useState(false)
  const [clarifications, setClarifications] = useState<{question:string;answer:string}[]>([])
  const [questions, setQuestions] = useState<string[]>([])
  const [answers, setAnswers] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  const [step, setStep] = useState<Step>(1)
  const [question, setQuestion] = useState(() => mbtiDraft?.title ?? '')
  const [category, setCategory] = useState<Category>('通用')

  const [pickedIds, setPickedIds] = useState<Set<number>>(new Set())

  const [pros, setPros] = useState<WeightedItem[]>([])
  const [cons, setCons] = useState<WeightedItem[]>([])

  const [conclusion, setConclusion] = useState<'做' | '不做'>('做')
  const [reason, setReason] = useState(() => mbtiDraft ? `${mbtiDraft.detail}${mbtiDraft.evidence.length ? `；AI 证据：${mbtiDraft.evidence.join('；')}` : ''}` : '')
  const [aiAdvice, setAiAdvice] = useState('')
  const [adviceKey, setAdviceKey] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [aiErr, setAiErr] = useState('')
  const [saveMsg, setSaveMsg] = useState('')

  // 第 2 步的 AI 匹配结果。matchKey 记录这份结果是针对哪个问题算的，
  // 问题改了要重算，没改就直接复用，免得来回翻步骤时反复烧接口。
  const [match, setMatch] = useState<MatchResult | null>(null)
  const [matchKey, setMatchKey] = useState('')
  const [matching, setMatching] = useState(false)
  const [matchErr, setMatchErr] = useState('')
  const [adopting, setAdopting] = useState('')

  const aiReady = isAiConfigured()

  const doScore = useMemo(() => pros.reduce((s, p) => s + p.weight, 0), [pros])
  const dontScore = useMemo(() => cons.reduce((s, c) => s + c.weight, 0), [cons])

  // 同类原则排前面
  const sortedPrinciples = useMemo(() => {
    return decisionPrinciples(principles, includeExperiments).slice().sort((a, b) => {
      if (a.category === category && b.category !== category) return -1
      if (b.category === category && a.category !== category) return 1
      return b.usageCount - a.usageCount
    })
  }, [principles, category, includeExperiments])

  /** 第 2 步下半区：AI 挑走的那些不再重复列，剩下的按同类优先排 */
  const restPrinciples = useMemo(() => {
    const hit = new Set(match?.matched.map((m) => m.id) ?? [])
    return sortedPrinciples.filter((p) => p.id === undefined || !hit.has(p.id))
  }, [sortedPrinciples, match])

  const togglePick = (id: number) => {
    const next = new Set(pickedIds)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPickedIds(next)
  }

  /** 当前问题+分类的指纹，用来判断已有的匹配结果还新不新鲜 */
  const currentKey = JSON.stringify([question.trim(),category,includeExperiments,sortedPrinciples.map((p)=>[p.id,p.updatedAt,p.title,p.lifecycleStatus])])
  const currentAdviceKey = JSON.stringify([question.trim(),category,includeExperiments,sortedPrinciples.filter((p)=>p.id!==undefined && pickedIds.has(p.id)),pros,cons])
  const currentAdvice = adviceKey===currentAdviceKey ? aiAdvice : ''

  /**
   * 让 AI 结合这件事的具体情况挑原则。
   * 返回的 id 一律拿本地库核对一遍再采信，模型编出来的 id 直接丢掉。
   */
  const runMatch = async () => {
    if (!question.trim()) return
    setMatching(true)
    setMatchErr('')
    try {
      const data = await aiChatJson<Partial<MatchResult>>(
        MATCH_SYSTEM,
        JSON.stringify({
          我在纠结: question.trim(),
          我选的分类: category,
          我的原则库: sortedPrinciples.map((p) => ({ id: p.id, 内容: p.title, 分类: p.category, 备注:p.note, 触发条件:p.triggerText, 适用边界:p.boundaryText, 状态:p.lifecycleStatus })),
        })
      )
      const ids = new Set(sortedPrinciples.map((p) => p.id))
      const matched = (Array.isArray(data.matched) ? data.matched : [])
        .filter((m): m is MatchHit => !!m && typeof m.id === 'number' && ids.has(m.id))
        .slice(0, 4)
        .map((m) => ({ id: m.id, why: str(m.why) }))
      const suggested = (Array.isArray(data.suggested) ? data.suggested : [])
        .filter((s): s is MatchSuggestion => !!s && !!str(s.title))
        .slice(0, 2)
        .map((s) => ({
          title: str(s.title),
          why: str(s.why),
          category: (CATEGORIES as string[]).includes(s.category) ? s.category : '通用',
        }))

      setMatch({ matched, suggested, tension: str(data.tension), missing: str(data.missing) })
      setMatchKey(currentKey)
      // AI 挑中的默认勾上，用户可以取消
      setPickedIds(new Set(matched.map((m) => m.id)))
    } catch (e) {
      setMatchErr(e instanceof Error ? e.message : String(e))
      setMatch(null)
    } finally {
      setMatching(false)
    }
  }

  /** 进第 2 步：问题没变过就复用上次结果，变了或还没算过就自动跑一轮 */
  const goStep2 = () => {
    setStep(2)
    if (match && matchKey === currentKey) return
    if (aiReady) void runMatch()
  }

  /** 把 AI 建议的角度收进原则库，收完就从建议列表里摘掉 */
  const adopt = async (s: MatchSuggestion) => {
    setAdopting(s.title)
    setMatchErr('')
    try {
      await write({ kind: 'principle.add', title: s.title, category: s.category, note: s.why, lifecycleStatus:'draft' })
      setMatch((m) => (m ? { ...m, suggested: m.suggested.filter((x) => x.title !== s.title) } : m))
    } catch (e) {
      setMatchErr(e instanceof Error ? e.message : String(e))
    } finally {
      setAdopting('')
    }
  }

  const askAi = async () => {
    setAiErr('')
    setAiAdvice('')
    setAiLoading(true)
    try {
      const additions = questions.map((question,i)=>({question,answer:answers[i]?.trim() || ''}))
      if (additions.some((q)=>!q.answer)) throw new Error('先回答关键问题再让 AI 继续分析，也可以不使用 AI，自行保存决定。')
      const full = [...clarifications,...additions].slice(-12)
      const used = sortedPrinciples.filter((p) => p.id !== undefined && pickedIds.has(p.id))
      const summary = JSON.stringify(
        {
          问题: question,
          分类: category,
          我的原则: used.map((p) => ({title:p.title,note:p.note,boundary:p.boundaryText,status:p.lifecycleStatus})),
          做的理由: pros,
          不做的理由: cons,
          补充事实: full,
        },
        null,
        1
      )
      const reply = normalizeDecisionAdvice(await aiChatJson(DECISION_ADVICE_SYSTEM,summary))
      setClarifications(full)
      setQuestions(reply.questions)
      setAnswers([])
      setAiAdvice(reply.advice)
      setAdviceKey(currentAdviceKey)
    } catch (e) {
      setAiErr(e instanceof Error ? e.message : String(e))
    } finally {
      setAiLoading(false)
    }
  }

  const reset = () => {
    setStep(1)
    setQuestion('')
    setCategory('通用')
    setPickedIds(new Set())
    setPros([])
    setCons([])
    setConclusion('做')
    setReason('')
    setAiAdvice('')
    setAiErr('')
    setMatch(null)
    setMatchKey('')
    setMatchErr('')
    setClarifications([])
    setQuestions([])
    setAnswers([])
    setIncludeExperiments(false)
    setMbtiDraft(null)
  }

  const save = async () => {
    if (!question.trim() || saving) return
    setAiErr('')
    setSaving(true)
    try {
      // 原则使用次数由服务器在同一事务里累计
      await write({
        kind: 'decision.add',
        question: question.trim(),
        category,
        principleIds: [...pickedIds],
        pros,
        cons,
        conclusion,
        reason: reason.trim(),
        aiAdvice: currentAdvice || undefined,
        includeExperiments,
        clarifications:[...clarifications,...questions.map((question,i)=>({question,answer:answers[i]?.trim() || ''}))].filter((q)=>q.answer),
        experiment: mbtiDraft ? {hypothesis:mbtiDraft.detail,expectedResult:reason.trim() || mbtiDraft.detail,reviewDueAt:Date.now()+mbtiDraft.reviewDays*86400000} : undefined,
      })
      if (mbtiDraft) sessionStorage.removeItem('life-os-decision-draft')
    } catch (e) {
      setAiErr(e instanceof Error ? e.message : String(e))
      return
    } finally {
      setSaving(false)
    }
    setSaveMsg(`已保存「${conclusion}」的决定，可到「决策日志」查看。`)
    reset()
    setTimeout(() => setSaveMsg(''), 4000)
  }

  const pickedList = sortedPrinciples.filter(
    (p) => p.id !== undefined && pickedIds.has(p.id)
  )

  if (!state) {
    return (
      <div className="card">
        <div className="empty">正在连接本机服务… 若一直停留在此，请确认已启动（npm run dev）。</div>
      </div>
    )
  }

  return (
    <>
      <div className="steps">
        {STEP_LABELS.map((label, i) => (
          <div
            key={label}
            className={`step${step === i + 1 ? ' active' : ''}${step > i + 1 ? ' done' : ''}`}
          >
            {i + 1}. {label}
          </div>
        ))}
      </div>

      {saveMsg && <div className="ok">{saveMsg}</div>}
      {aiErr && <div className="err">{aiErr}</div>}
      {mbtiDraft && <div className="pc-note"><b>来自人格变化的 AI 实验草稿</b> 可修改后再保存，保存时建立 {mbtiDraft.reviewDays} 天后复盘的实验；保存前不会写入数据库。</div>}

      {step === 1 && (
        <div className="card">
          <h3 className="card-title">你现在在犹豫什么？</h3>
          <div className="field-row">
            <div>
              <label className="field">事情描述</label>
              <textarea
                value={question}
                disabled={matching || aiLoading}
                placeholder="把纠结的事写清楚。例如：要不要花 8000 块买一台新笔记本？"
                onChange={(e) => {setQuestion(e.target.value);setMatch(null);setPickedIds(new Set());setAiAdvice('');setClarifications([]);setQuestions([]);setAnswers([])}}
              />
            </div>
          </div>
          <div className="field-row" style={{ maxWidth: 240 }}>
            <div>
              <label className="field">这件事属于</label>
              <select value={category} disabled={matching || aiLoading} onChange={(e) => {setCategory(e.target.value as Category);setMatch(null);setPickedIds(new Set());setAiAdvice('');setClarifications([]);setQuestions([]);setAnswers([])}}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            className="btn btn-primary"
            disabled={!question.trim()}
            onClick={goStep2}
          >
            下一步：对照原则
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="card">
          <h3 className="card-title">哪些原则适用？（{pickedIds.size} 条已选）</h3>
          <label className="pc-item" style={{marginBottom:12}}>
            <input type="checkbox" checked={includeExperiments} disabled={matching} onChange={(e)=>{setIncludeExperiments(e.target.checked);setMatch(null);setPickedIds(new Set());setAiAdvice('');setQuestions([]);setAnswers([])}} />
            <span>同时参考实验中原则（仅本次；草稿和归档不参与）</span>
          </label>
          <p className="card-hint">
            {aiReady
              ? 'AI 会先读你写的这件事，从原则库里挑出真正适用的几条，并指出库里缺的角度。'
              : `「${category}」相关的原则排在了前面。想让 AI 结合具体情况挑原则，先到「设置」配置 AI 接口。`}
          </p>

          {aiReady && (
            <div className="toolbar">
              <button className="btn" onClick={() => void runMatch()} disabled={matching}>
                {matching ? <span className="spin" /> : null}
                {matching ? 'AI 正在读你的原则库…' : match ? '重新匹配' : 'AI 帮我匹配原则'}
              </button>
              {match && !matching && <span className="card-hint" style={{ margin: 0 }}>已针对这件事匹配过一轮</span>}
            </div>
          )}
          {matchErr && <div className="err">{matchErr}</div>}

          {match && (
            <>
              {match.matched.length > 0 ? (
                <>
                  <div className="pc-group">
                    <span className="pc-group-title">AI 认为适用</span>
                    <span className="pc-group-count">{match.matched.length} 条 · 已默认勾选</span>
                  </div>
                  <div className="pc-list">
                    {match.matched.map((m) => {
                      const p = principles.find((x) => x.id === m.id)
                      if (!p) return null
                      return (
                        <label className="pc-item pc-hit" key={m.id} style={{ cursor: 'pointer' }}>
                          <input type="checkbox" checked={pickedIds.has(m.id)} onChange={() => togglePick(m.id)} />
                          <span className="pc-main">
                            <span className="pc-text">{p.title}</span>
                            {m.why && <span className="pc-why">↳ {m.why}</span>}
                          </span>
                          <span className="tag">{p.category}</span>
                        </label>
                      )
                    })}
                  </div>
                </>
              ) : (
                <div className="pc-note">
                  <b>AI 判断</b>
                  原则库里没有哪条能直接套到这件事上，下面可以手动挑，或者看 AI 的补充建议。
                </div>
              )}

              {match.suggested.length > 0 && (
                <>
                  <div className="pc-group">
                    <span className="pc-group-title">AI 补充的角度</span>
                    <span className="pc-group-count">确认后收为草稿，不直接成为正式决策依据</span>
                  </div>
                  <div className="pc-list">
                    {match.suggested.map((s) => (
                      <div className="pc-item" key={s.title} style={{ alignItems: 'flex-start' }}>
                        <span className="pc-main">
                          <span className="pc-text">{s.title}</span>
                          {s.why && <span className="pc-why">↳ {s.why}</span>}
                        </span>
                        <span className="tag">{s.category}</span>
                        <button
                          className="btn btn-sm"
                          onClick={() => void adopt(s)}
                          disabled={adopting === s.title}
                        >
                          {adopting === s.title ? <span className="spin" /> : null}
                          {adopting === s.title ? '收录中…' : '收进原则库'}
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {match.tension && (
                <div className="pc-note pc-note-warn">
                  <b>原则之间有张力</b>
                  {match.tension}
                </div>
              )}
              {match.missing && (
                <div className="pc-note">
                  <b>库里的缺口</b>
                  {match.missing}
                </div>
              )}
            </>
          )}

          <div className="pc-group">
            <span className="pc-group-title">{match ? '我的其他原则' : '我的原则'}</span>
            <span className="pc-group-count">
              {sortedPrinciples.length - (match?.matched.length ?? 0)} 条
            </span>
          </div>
          <div className="pc-list" style={{ maxHeight: 320, overflowY: 'auto' }}>
            {restPrinciples.map((p) => (
              <label className="pc-item" key={p.id} style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={p.id !== undefined && pickedIds.has(p.id)}
                  onChange={() => p.id !== undefined && togglePick(p.id)}
                />
                <span className="pc-text">{p.title}</span>
                <span className="tag">{p.category}</span>
              </label>
            ))}
            {sortedPrinciples.length === 0 && (
              <div className="empty">暂无可用的正式原则；可去「原则库」完善，或明确勾选本次参考实验中原则。</div>
            )}
            {sortedPrinciples.length > 0 && restPrinciples.length === 0 && match && (
              <div className="empty">其余原则都不适用于这件事，AI 已经挑完了。</div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button className="btn" onClick={() => setStep(1)}>
              上一步
            </button>
            <button className="btn btn-primary" onClick={() => setStep(3)}>
              下一步：权衡利弊
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="card">
          <h3 className="card-title">权衡利弊</h3>
          <p className="card-hint">给每条理由打 1-5 的权重（5 = 对你非常重要）。</p>
          <div className="pc-grid">
            <div>
              <div className="section-label" style={{ marginTop: 0, color: 'var(--brand)' }}>
                做的理由（{doScore} 分）
              </div>
              <WeightEditor items={pros} onChange={setPros} positive />
            </div>
            <div>
              <div className="section-label" style={{ marginTop: 0, color: 'var(--danger)' }}>
                不做的理由（{dontScore} 分）
              </div>
              <WeightEditor items={cons} onChange={setCons} positive={false} />
            </div>
          </div>
          <div className="balance">
            <div
              className="balance-do"
              style={{ width: `${doScore + dontScore === 0 ? 50 : (doScore / (doScore + dontScore)) * 100}%` }}
            />
          </div>
          <div className="balance-label">
            <span>做 {doScore}</span>
            <span>不做 {dontScore}</span>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button className="btn" onClick={() => setStep(2)}>
              上一步
            </button>
            <button className="btn btn-primary" onClick={() => setStep(4)}>
              下一步：得出结论
            </button>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="card">
          <h3 className="card-title">得出结论</h3>
          <div className="field-row" style={{ maxWidth: 260 }}>
            <div>
              <label className="field">你的决定</label>
              <select
                value={conclusion}
                onChange={(e) => setConclusion(e.target.value as '做' | '不做')}
              >
                <option value="做">做</option>
                <option value="不做">不做</option>
              </select>
            </div>
          </div>
          <div className="field-row">
            <div>
              <label className="field">一句话理由</label>
              <input
                type="text"
                value={reason}
                placeholder="例如：符合「可逆快定」原则，先试再调"
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          </div>

          {pickedList.length > 0 && (
            <div className="j-row" style={{ marginBottom: 12 }}>
              <b>依据原则：</b>
              {pickedList.map((p) => p.title).join('；')}
            </div>
          )}

          {!isAiConfigured() ? (
            <p className="card-hint" style={{ marginBottom: 12 }}>
              想让 AI 一起分析？先到「设置」里配置 AI 接口（数据只发给你自己配置的服务）。
            </p>
          ) : (
            <button className="btn" onClick={askAi} disabled={aiLoading}>
              {aiLoading ? <span className="spin" /> : null}
              {aiLoading ? 'AI 思考中…' : '让 AI 帮我分析'}
            </button>
          )}

          {currentAdvice && (
            <div className="ai-box" style={{ marginTop: 12 }}>
              <div className="ai-box-label">AI 分析</div>
              {currentAdvice}
            </div>
          )}

          {questions.length>0 && <div className="ai-box" style={{marginTop:12}}>
            <div className="ai-box-label">先补充关键信息，再给建议</div>
            {questions.map((q,i)=><label className="field" key={q} style={{display:'block',marginTop:12}}>{q}<textarea value={answers[i] || ''} disabled={aiLoading} onChange={(e)=>setAnswers((a)=>questions.map((_,j)=>j===i ? e.target.value : a[j] || ''))} /></label>)}
            <button className="btn" disabled={aiLoading || questions.some((_,i)=>!answers[i]?.trim())} onClick={()=>void askAi()}>提交回答，继续分析</button>
          </div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <button className="btn" onClick={() => setStep(3)}>
              上一步
            </button>
            <button className="btn btn-primary" onClick={save} disabled={!question.trim() || saving || aiLoading || matching}>
              {saving ? '保存中…' : mbtiDraft ? '保存为决策实验' : '保存到决策日志'}
            </button>
          </div>
        </div>
      )}

      <p style={{ color: 'var(--text-3)', fontSize: 12, marginTop: 8 }}>
        上次保存时间会记录在日志中 · 当前时间 {fmtTime(Date.now())}
      </p>
    </>
  )
}
