import { useState } from 'react'
import { dayStr, fmtTime, type Decision } from '../db'
import { useServerState, write } from '../api'

const REVIEW_DAYS = [3, 7, 14, 30]

export default function Journal() {
  const state = useServerState()
  const [opErr, setOpErr] = useState('')
  // 当前展开的实验表单：哪条决策 + 处于「转实验」还是「记录结果」
  const [form, setForm] = useState<{ id: number; mode: 'start' | 'result' } | null>(null)
  const [hypothesis, setHypothesis] = useState('')
  const [expected, setExpected] = useState('')
  const [reviewDays, setReviewDays] = useState(7)
  const [actual, setActual] = useState('')
  const [processReview, setProcessReview] = useState('')
  const [outcomeFactors, setOutcomeFactors] = useState('')
  const [busy, setBusy] = useState(false)

  const pMap = new Map((state?.principles ?? []).map((p) => [p.id!, p.title]))
  const aMap = new Map((state?.actions ?? []).map((a) => [a.id!, a.title]))
  // /api/state 返回的决策已按时间倒序
  const list = state?.decisions ?? []

  const err = (e: unknown) => setOpErr(e instanceof Error ? e.message : String(e))

  /** 把一条决策升级为可复盘的实验：写下假设与预期，到复盘日回来对答案 */
  const startExperiment = async (d: Decision) => {
    if (d.id === undefined || !hypothesis.trim()) return
    setBusy(true)
    try {
      await write({
        kind: 'decision.experiment.update',
        id: d.id,
        experimentStatus: 'experiment',
        hypothesis: hypothesis.trim(),
        expectedResult: expected.trim(),
        reviewDueAt: Date.now() + reviewDays * 86400000,
        // 保留这条决策已有的关联行动，整行回写否则会被清空
        actionId: d.actionId,
        aiConclusion: d.aiConclusion,
      })
      setForm(null)
      setHypothesis('')
      setExpected('')
    } catch (e) {
      err(e)
    } finally {
      setBusy(false)
    }
  }

  /** 复盘收尾：填实际结果，状态→已复盘。假设/预期/复盘日/关联行动/AI 结论全部原样回写，避免被清空 */
  const finishExperiment = async (d: Decision) => {
    if (d.id === undefined || !actual.trim()) return
    setBusy(true)
    try {
      await write({
        kind: 'decision.experiment.update',
        id: d.id,
        experimentStatus: 'reviewed',
        hypothesis: d.hypothesis,
        expectedResult: d.expectedResult,
        actualResult: actual.trim(),
        processReview: processReview.trim(),
        outcomeFactors: outcomeFactors.trim(),
        reviewDueAt: d.reviewDueAt,
        actionId: d.actionId,
        aiConclusion: d.aiConclusion,
      })
      setForm(null)
      setActual('')
    } catch (e) {
      err(e)
    } finally {
      setBusy(false)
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
      {opErr && <div className="err">{opErr}</div>}
      <div className="card">
        <h3 className="card-title">决策日志（{list.length}）</h3>
        <p className="card-hint">
          每次在「决策台」保存的决定都会出现在这里。没把握的决定可以转成实验：写下假设，到期用事实对答案。
        </p>
        {list.length === 0 && (
          <div className="empty">还没有决策记录，去「决策台」做第一个决定吧。</div>
        )}
        {list.map((d) => (
          <div className="journal-card" key={d.id}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className={`tag ${d.conclusion === '做' ? 'badge-do' : d.conclusion === '不做' ? 'badge-dont' : ''}`}>
                {d.conclusion}
              </span>
              <span className="tag">{d.category}</span>
              {d.experimentStatus !== 'none' && (
                <span className="tag">{d.experimentStatus === 'reviewed' ? '已复盘' : '实验中'}</span>
              )}
              <span className="p-meta">{fmtTime(d.createdAt)}</span>
              <span style={{ flex: 1 }} />
              {d.experimentStatus === 'none' && (
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setForm({ id: d.id!, mode: 'start' })
                    setHypothesis('')
                    setExpected('')
                  }}
                >
                  转为实验
                </button>
              )}
              {(d.experimentStatus === 'experiment' || d.experimentStatus === 'draft') && (
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setForm({ id: d.id!, mode: 'result' })
                    setActual('')
                    setProcessReview(d.processReview || '')
                    setOutcomeFactors(d.outcomeFactors || '')
                  }}
                >
                  记录结果
                </button>
              )}
              <button
                className="btn-danger-ghost btn btn-sm"
                onClick={() =>
                  d.id !== undefined &&
                  write({ kind: 'decision.delete', id: d.id }).catch(err)
                }
              >
                删除
              </button>
            </div>
            <div className="j-q">{d.question}</div>
            <div className="j-row">
              <b>理由：</b>
              {d.reason || '（未填写）'}
            </div>
            {d.principleIds.length > 0 && (
              <div className="j-row">
                <b>依据原则：</b>
                {d.basis?.version===1 ? (d.basis.principles ?? []).map((p)=>p.title).join('；') : d.principleIds.map((id) => pMap.get(id) || `已删除原则 #${id}`).join('；')}
              </div>
            )}
            <details style={{marginBottom:10}}>
              <summary>{d.basis?.version===1 ? '查看决策当时的依据快照':'历史记录：未保存当时的原则快照'}</summary>
              {d.basis?.version===1 ? <div className="ai-box" style={{marginTop:8}}>
                <p className="card-hint">保存时冻结，之后修改或删除原则不影响这里。</p>
                {(d.basis.principles ?? []).map((p)=><div className="j-row" key={p.id}><b>{p.title}</b>（{p.lifecycleStatus==='experiment' ? '实验中':'正式'}）{p.note ? ` · ${p.note}`:''}{p.boundaryText ? ` · 边界：${p.boundaryText}`:''}</div>)}
                {(d.basis.clarifications ?? []).map((q,i)=><div className="j-row" key={i}><b>{q.question}</b>：{q.answer}</div>)}
                {!d.basis.principles?.length && <p className="card-hint">当时未引用原则；理由、利弊、决定及 AI 建议保存在此记录。</p>}
              </div> : <p className="card-hint">这条旧记录无法补造当时的原则内容；显示的是现有原则名称，仅供参考。</p>}
            </details>
            <div className="j-row">
              <b>利（{d.pros.reduce((s, p) => s + p.weight, 0)}）：</b>
              {d.pros.map((p) => `${p.text}(${p.weight})`).join('、') || '无'}
            </div>
            <div className="j-row">
              <b>弊（{d.cons.reduce((s, c) => s + c.weight, 0)}）：</b>
              {d.cons.map((c) => `${c.text}(${c.weight})`).join('、') || '无'}
            </div>
            {d.experimentStatus !== 'none' && (
              <div className="ai-box" style={{ marginTop: 8 }}>
                <div className="ai-box-label">
                  决策实验{d.experimentStatus === 'reviewed' ? ' · 已复盘' : ''}
                </div>
                <div className="j-row">
                  <b>假设：</b>
                  {d.hypothesis || '（未填写）'}
                </div>
                {d.expectedResult && (
                  <div className="j-row">
                    <b>预期：</b>
                    {d.expectedResult}
                  </div>
                )}
                <div className="j-row">
                  <b>复盘日：</b>
                  {d.reviewDueAt ? dayStr(d.reviewDueAt) : '未设'}
                  {d.reviewDueAt && d.experimentStatus !== 'reviewed' && d.reviewDueAt < Date.now() && (
                    <span style={{ color: 'var(--danger)' }}>（已到期）</span>
                  )}
                </div>
                {d.actionId !== undefined && aMap.get(d.actionId) && (
                  <div className="j-row">
                    <b>关联行动：</b>
                    {aMap.get(d.actionId)}
                  </div>
                )}
                {d.actualResult && (
                  <div className="j-row">
                    <b>实际结果：</b>
                    {d.actualResult}
                  </div>
                )}
                {d.processReview && <div className="j-row"><b>过程质量：</b>{d.processReview}</div>}
                {d.outcomeFactors && <div className="j-row"><b>外部因素／运气：</b>{d.outcomeFactors}</div>}
              </div>
            )}
            {form && form.id === d.id && form.mode === 'start' && (
              <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                <input
                  type="text"
                  value={hypothesis}
                  placeholder="假设：按这个决定做，会发生什么"
                  onChange={(e) => setHypothesis(e.target.value)}
                />
                <input
                  type="text"
                  value={expected}
                  placeholder="预期结果：什么现象算符合预期（可省）"
                  onChange={(e) => setExpected(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 8 }}>
                  <select
                    style={{ width: 150 }}
                    value={reviewDays}
                    onChange={(e) => setReviewDays(Number(e.target.value))}
                  >
                    {REVIEW_DAYS.map((days) => (
                      <option key={days} value={days}>
                        {days} 天后复盘
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn btn-primary"
                    disabled={!hypothesis.trim() || busy}
                    onClick={() => void startExperiment(d)}
                  >
                    {busy ? '保存中…' : '开始实验'}
                  </button>
                  <button className="btn" onClick={() => setForm(null)}>
                    取消
                  </button>
                </div>
              </div>
            )}
            {form && form.id === d.id && form.mode === 'result' && (
              <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                <p className="card-hint">先看当时掌握的信息、原则与风险，再看结果；好结果不一定代表好决策，坏结果也不一定代表决策差。</p>
                <input
                  type="text"
                  value={actual}
                  placeholder="实际结果：照假设执行后，真实发生了什么"
                  onChange={(e) => setActual(e.target.value)}
                />
                <label className="field">当时的判断过程如何？<textarea value={processReview} onChange={(e)=>setProcessReview(e.target.value)} placeholder="信息够不够？有无忽略风险？是否遵守当时的原则？" /></label>
                <label className="field">结果受哪些外部因素影响？<textarea value={outcomeFactors} onChange={(e)=>setOutcomeFactors(e.target.value)} placeholder="哪些是执行可控的，哪些来自运气或环境变化？" /></label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="btn btn-primary"
                    disabled={!actual.trim() || busy}
                    onClick={() => void finishExperiment(d)}
                  >
                    {busy ? '保存中…' : '完成复盘'}
                  </button>
                  <button className="btn" onClick={() => setForm(null)}>
                    取消
                  </button>
                </div>
              </div>
            )}
            {d.aiAdvice && (
              <div className="ai-box" style={{ marginTop: 8 }}>
                <div className="ai-box-label">AI 分析</div>
                {d.aiAdvice}
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  )
}
