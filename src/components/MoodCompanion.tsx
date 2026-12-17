import { useEffect, useRef, useState } from 'react'
import { ArrowRight, MessageCircle, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react'
import { aiChatJson, isAiConfigured } from '../ai'
import type { ServerState } from '../api'
import { MOOD_LABELS, clampMood } from '../mood'
import { zodiacByNumber } from '../zodiac'
import { companionContext, companionGrowth, companionSystem, parseCompanionResult, type CompanionResult, type CompanionTurn } from '../lib/mood-companion'

const HELLOS = ['不必选出一个完美的分数，先说说此刻的你。', '心情和精力可以不一致，我会分开听你说。', '休息也有意义。这里不会因为低落或漏记扣分。']

export default function MoodCompanion({ state, day, mood, energy, onApply, onConfirm, onSettings }: {
  state: ServerState; day: string; mood: number; energy: number
  onApply: (result: CompanionResult) => void
  onConfirm: (result: CompanionResult) => Promise<void>
  onSettings: () => void
}) {
  const [description, setDescription] = useState('')
  const [turns, setTurns] = useState<CompanionTurn[]>([])
  const [result, setResult] = useState<{ value: CompanionResult; fingerprint: string; day: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const [hello, setHello] = useState(0)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const context = companionContext(state, day)
  const fingerprint = JSON.stringify(context)
  const growth = companionGrowth(state)
  const stale = result && (result.fingerprint !== fingerprint || result.day !== day)
  const meta = zodiacByNumber(result?.value.zodiac.number ?? 0)
  const ready = isAiConfigured()
  const ask = async () => {
    if (busy || confirming) return
    if (!ready) { onSettings(); return }
    if (!description.trim()) return
    const next: CompanionTurn[] = [...turns, { role: 'user' as const, text: description.trim() }].slice(-11)
    setBusy(true); setError(''); setResult(null); setConfirmed(false)
    const abort = new AbortController()
    controller.current = abort
    const timeout = window.setTimeout(() => abort.abort(), 95000)
    try {
      const output = await aiChatJson<unknown>(companionSystem(), JSON.stringify({ context, conversation: next }), abort.signal)
      if (abort.signal.aborted) return
      const value = parseCompanionResult(output, context)
      setTurns([...next, { role: 'assistant', text: value.reply }])
      setResult({ value, fingerprint, day }); setDescription('')
    } catch (e) {
      if (abort.signal.aborted) setError('请求已取消或超过 95 秒，文字仍在，可以重试。')
      else setError(e instanceof Error ? e.message : '精灵暂时没能回应，请重试。')
    } finally { window.clearTimeout(timeout); controller.current = null; setBusy(false) }
  }
  const confirm = async () => {
    if (!result || stale || confirming || busy || confirmed) return
    setConfirming(true); setError('')
    try { await onConfirm(result.value); setConfirmed(true) }
    catch (e) { setError(e instanceof Error ? e.message : '保存失败，请重试。') }
    finally { setConfirming(false) }
  }

  return <section className="mood-companion" aria-labelledby="mood-companion-title">
    <div className="companion-stage">
      <h2 id="mood-companion-title">让感受，有个听众</h2>
      <p>你的情绪精灵 · {growth.stage}</p>
      <button className={`companion-character energy-${clampMood(energy)}`} type="button" aria-label="和情绪精灵打个招呼" onClick={() => setHello(i => (i + 1) % HELLOS.length)}>
        <span className={`companion-sprite pose-${busy ? 6 : clampMood(mood)}`} aria-hidden="true" />
      </button>
      <p className="companion-hello" aria-live="polite">{busy ? '我在认真听，也在回看你今天的记录…' : HELLOS[hello]}</p>
      <details className="companion-growth"><summary>{growth.moments} 个相伴时刻</summary><p>{growth.days} 天真实记录 + {growth.completed} 件完成行动。同日更新不重复累计；低落、休息和漏记不扣分。这不是健康或人格评分。</p></details>
    </div>
    <div className="companion-conversation">
      <div className="companion-conversation-head"><h3><MessageCircle size={19} /> 此刻，想说些什么？</h3><span>自由描述优先</span></div>
      {turns.length > 0 && <details className="companion-history"><summary>本轮对话 · {Math.ceil(turns.length / 2)} 次交流</summary><div>{turns.map((turn, i) => <p key={i}><strong>{turn.role === 'user' ? '你' : '精灵'}：</strong>{turn.text}</p>)}</div><p>只保留最近 6 次交流，离开页面即清空；需要记下的摘要由你确认保存。</p></details>}
      <label className="companion-input"><span>{turns.length ? '继续说说' : '描述你的感受、精力，或刚刚发生的一件事'}</span><textarea rows={3} maxLength={1000} value={description} disabled={busy || confirming} placeholder="比如：有点累，但刚刚做出了一个重要决定，心里反而踏实了。" onChange={e => setDescription(e.target.value)} /><small>{description.length}/1000 · 不需要先给自己打分</small></label>
      <details className="companion-privacy"><summary><ShieldCheck size={16} /> AI 将读取哪些内容？</summary><p>发送到你在设置中配置的 AI 服务：本轮对话、今日已保存的心情/精力/备注、{context.decisions.length} 条今日决策、{context.actions.length} 条今日行动。行动包括标为今日、今日创建/完成或今日到期的事项。不发送完整聊天历史、原则库或人格记录。</p><pre>{JSON.stringify(context, null, 2)}</pre><p>对话仅留在本页。这里只做日常自我理解，不作心理诊断。</p></details>
      <div className="companion-actions">
        <button className="btn btn-primary" disabled={(ready && !description.trim()) || busy || confirming} onClick={() => void ask()}><Sparkles size={17} />{busy ? '精灵正在理解…' : ready ? turns.length ? '继续和精灵聊' : '让精灵理解我' : '配置 AI 后开始'}</button>
        {busy && <button className="btn btn-ghost" onClick={() => controller.current?.abort()}><X size={16} />取消</button>}
        {turns.length > 0 && !busy && <button className="btn btn-ghost" disabled={confirming} onClick={() => { setTurns([]); setResult(null); setConfirmed(false); setError('') }}><RefreshCw size={16} />新一轮</button>}
      </div>
      {error && <p className="mood-ai-error" role="alert">{error}</p>}
      {result && <div className="companion-result" aria-live="polite">
        <p className="companion-reply">{result.value.reply}</p>
        <div className="companion-result-heading"><strong>{meta?.name} · {meta?.technique}</strong><span>AI 暂时解读{confirmed ? ' · 已保存' : ' · 未保存'}</span></div>
        <p>{result.value.zodiac.evaluation}</p>
        <details><summary>为什么是它？查看证据</summary><p>{result.value.zodiac.reason}</p><ul>{result.value.zodiac.sources.map(s => <li key={s}>{s === 'conversation' ? '本轮自由描述' : s === 'checkin' ? '今日已保存状态' : context.decisions.find(d => d.source === s)?.question ?? context.actions.find(a => a.source === s)?.title ?? '本次分析引用的今日记录'}</li>)}</ul></details>
        <p>建议心情：{MOOD_LABELS[clampMood(result.value.mood)]} {result.value.mood}/5 · 精力 {result.value.energy}/5</p>
        {!confirmed && <>
          {stale && <p className="companion-stale">今日记录已经变化，请重新描述并分析后再采用。</p>}
          <div className="companion-actions"><button className="btn btn-primary" disabled={Boolean(stale) || busy || confirming} onClick={() => void confirm()}>{confirming ? '正在保存…' : '确认解读并保存'}<ArrowRight size={16} /></button><button className="btn" disabled={Boolean(stale) || busy || confirming} onClick={() => onApply(result.value)}>只回填状态</button></div>
          <p className="companion-warning">确认会保存今天的心情、精力、摘要和生肖，覆盖同日旧记录；不修改人格。回填仍需在下方手动保存。</p>
        </>}
      </div>}
    </div>
  </section>
}
