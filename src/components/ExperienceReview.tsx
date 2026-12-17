import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, Check, MessageSquare, Plus } from "lucide-react";
import { refreshState, type ServerState } from "../api";
import { experienceRequest } from "../lib/experience-client";
import type { ExperienceAnalysisOptions, ExperienceCitation, ExperienceContextKind, ExperienceFinding, ExperienceRecord, ExperienceReport, ExperienceSuggestion } from "../lib/experiences";

const labels = { action: "行动池", decision: "待决策记录", principle: "候选原则" };
const navigate = (target: ExperienceContextKind) => window.dispatchEvent(new CustomEvent("life-os-nav", { detail: { page: target === "action" ? "actions" : target === "decision" ? "journal" : "principles" } }));

export function ExperienceContextPicker({ state, options, onChange }: { state: Pick<ServerState, "actions" | "decisions" | "principles">; options: ExperienceAnalysisOptions; onChange: (value: ExperienceAnalysisOptions) => void }) {
  const context = options.context ?? { actions: [], decisions: [], principles: [] };
  const count = context.actions.length + context.decisions.length + context.principles.length;
  const [query, setQuery] = useState("");
  const groups = [
    { key: "actions" as const, label: "行动与执行结果", rows: state.actions.map(a => ({ id: a.id, title: `${a.title} · ${a.status === "done" ? "已完成" : "待办"}` })) },
    { key: "decisions" as const, label: "决策", rows: state.decisions.map(d => ({ id: d.id, title: d.question })) },
    { key: "principles" as const, label: "原则", rows: state.principles.map(p => ({ id: p.id, title: p.title })) },
  ];
  return <details className="experience-context-picker">
    <summary>选入关联资料 <span>{count ? `已选 ${count} 条` : "默认不读取"}</span></summary>
    <p>只发送勾选记录的用户内容与执行结果，不发送聊天或历史 AI 结论。最多 20 条。</p>
    <input type="search" aria-label="搜索关联资料" placeholder="搜索行动、决策、原则" value={query} onChange={e => setQuery(e.target.value)} />
    <div className="experience-context-groups">{groups.map(g => <fieldset key={g.key}>
      <legend>{g.label}</legend>
      {g.rows.filter(r => context[g.key].includes(r.id!) || r.title.toLowerCase().includes(query.toLowerCase())).map(row => row.id && <label key={row.id}>
        <input type="checkbox" checked={context[g.key].includes(row.id)} disabled={count >= 20 && !context[g.key].includes(row.id)} onChange={e => onChange({ ...options, context: { ...context, [g.key]: e.target.checked ? [...context[g.key], row.id!] : context[g.key].filter(id => id !== row.id) } })} />
        <span>{row.title}</span>
      </label>)}
      {!g.rows.length && <p>还没有相关记录</p>}
    </fieldset>)}</div>
  </details>;
}

export function ExperienceReviewOverview({ report }: { report: ExperienceReport }) {
  return <details className="experience-review-overview experience-outline-section" open>
    <summary>本次复盘概要</summary><p>{report.summary}</p>
    {!!report.materials.length && <details className="experience-overview-materials"><summary>本次素材 · {report.materials.length} 项</summary><ul>{report.materials.map((m, i) => <li key={i}>{m}</li>)}</ul></details>}
    {report.review ? <details className="experience-review-section">
      <summary>素材覆盖与分析依据 <span>{report.sourceRefs.length} 个原文片段 · {report.review.context.length} 条关联资料</span></summary>
      <p className="experience-mini-hint">展示发送的片段数，不代表 AI 已正确理解全部内容。模型：{report.review.model}</p>
      <ul className="experience-coverage">{report.review.coverage.map((c, i) => <li key={i}><strong>{c.label}</strong><span>{c.included} / {c.available} 片段</span><small>{c.reason}</small></li>)}</ul>
      {report.review.context.map(c => <details key={c.source.id}><summary>{c.source.label}</summary><p className="experience-snapshot">{c.source.text}</p><small>这是生成时的快照，不自动读取后续更改。</small></details>)}
    </details> : <p className="experience-mini-hint">历史简版 · 更新分析后生成完整复盘；不会自动调用 AI。</p>}
  </details>;
}

export default function ExperienceReview({ record, report, disabled, citation, onRecord, onAnalyze }: {
  record: ExperienceRecord; report: ExperienceReport; disabled: boolean;
  citation: (c: ExperienceCitation, i: number) => ReactNode;
  onRecord: (r: ExperienceRecord) => void; onAnalyze: () => void;
}) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"question" | "correction" | "result">("question");
  const [resultId, setResultId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<{ suggestion: ExperienceSuggestion; target: ExperienceContextKind; title: string; detail: string; minutes: number; reviewDay: string } | null>(null);
  const previewForm = useRef<HTMLFormElement>(null);
  const previewTitle = useRef<HTMLInputElement>(null);
  const previewTrigger = useRef<HTMLButtonElement | null>(null);
  const previewId = preview?.suggestion.id;
  const previewTarget = preview?.target;
  useEffect(() => {
    if (previewId) {
      previewForm.current?.scrollIntoView({ block: "center", behavior: "auto" });
      previewTitle.current?.focus({ preventScroll: true });
    } else {
      previewTrigger.current?.focus({ preventScroll: true });
    }
  }, [previewId, previewTarget]);
  const suggestions = report.review?.suggestions ?? [];
  const savedSuggestions = record.reports.flatMap(r => r.review?.suggestions.map(s => ({ ...s, reportId: r.id })) ?? []);
  const focusFollowup = () => {
    const field = document.getElementById("experience-followup-text");
    const section = field?.closest("details");
    if (section) section.open = true;
    requestAnimationFrame(() => field?.focus());
  };
  const act = async (work: () => Promise<void>) => {
    setPending(true); setError(""); setNotice("");
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setPending(false); }
  };
  const chapter = (title: string, blocks: ExperienceFinding[], empty: string) => <details className="experience-review-section">
    <summary>{title}<span>{blocks.length ? `${blocks.length} 条` : "依据不足"}</span></summary>
    {blocks.length ? blocks.map((f, i) => <div className="experience-review-block" key={i}><h4>{f.title}</h4><p>{f.detail}</p><div className="experience-citations">{f.citations.map(citation)}</div></div>) : <p>{empty}</p>}
  </details>;
  return <div className="experience-review-detail">
    {report.review && <>
      {chapter("可能原因", report.review.causes, "现有资料不足以判断原因，不作因果定论。")}
      {chapter("其他可能解释", report.review.alternatives, "尚缺少能支持替代解释的资料，可在下方补充情境。")}
      {chapter("与历史经历的变化", report.review.changes, "未选入足够历史证据，不能判断改善或退步。可在参考范围中选择其他经历。")}
    </>}
    <details className="experience-review-suggestions experience-outline-section" open>
      <summary>下一步 · 可验证的小尝试 <span>{suggestions.length ? `${suggestions.length} 条建议` : "按原报告核对"}</span></summary>
      {suggestions.map(s => <article key={s.id} className="experience-suggestion">
        <h4>{s.title}</h4><p>{s.detail}</p><ol>{s.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
        <dl><dt>完成标准</dt><dd>{s.successCriteria}</dd><dt>预计投入</dt><dd>{s.minutes} 分钟</dd><dt>复盘日期</dt><dd>{s.reviewDay}</dd></dl>
        <div className="experience-citations">{s.citations.map(citation)}</div>
        <div className="experience-suggestion-actions">{(Object.keys(labels) as ExperienceContextKind[]).map(target => {
          const adopted = record.adoptions?.find(a => !a.restored && a.reportId === report.id && a.suggestionId === s.id && a.target === target);
          return adopted ? <button className="btn btn-sm" key={target} onClick={() => navigate(target)}><Check size={14} />查看{labels[target]} #{adopted.entityId}<ArrowUpRight size={14} /></button> : <button className="btn btn-sm" key={target} disabled={disabled || pending || report.stale || report.incomplete} onClick={e => { previewTrigger.current = e.currentTarget; setPreview({ suggestion: s, target, title: s.title, detail: s.steps.join("\n"), minutes: s.minutes, reviewDay: s.reviewDay }); }}><Plus size={14} />加入{labels[target]}</button>;
        })}
        <button className="btn btn-sm" disabled={disabled || pending} onClick={() => { setKind("result"); setResultId(s.id); focusFollowup(); }}>记录实际结果</button></div>
      </article>)}
      {!suggestions.length && <p className="experience-mini-hint">{report.nextSteps.length ? report.nextSteps.join("\n") : "尚无可验证建议，补齐未知信息后再分析。"}</p>}
    </details>
    {preview && <form ref={previewForm} className="experience-adopt-preview" onSubmit={e => { e.preventDefault(); void act(async () => {
      const r = await experienceRequest<ExperienceRecord>("/adopt", { id: record.id, version: record.version, reportId: report.id, suggestionId: preview.suggestion.id, target: preview.target, confirmed: true, title: preview.title, detail: preview.detail, minutes: preview.minutes, reviewDay: preview.reviewDay });
      onRecord(r); setPreview(null); setNotice(`已加入${labels[preview.target]}，没有覆盖现有记录。`); await refreshState();
    }); }}>
      <h4>确认加入{labels[preview.target]}</h4><p>只新增这条记录。原则以候选状态保存，决策以待决策状态保存；验收标准和证据随记录保留。</p>
      <label>标题<input ref={previewTitle} required maxLength={180} value={preview.title} onChange={e => setPreview({ ...preview, title: e.target.value })} /></label>
      <label>具体步骤 / 内容<textarea required maxLength={6000} value={preview.detail} onChange={e => setPreview({ ...preview, detail: e.target.value })} /></label>
      <div className="experience-review-fields"><label>投入分钟<input type="number" required min={1} max={480} value={preview.minutes} onChange={e => setPreview({ ...preview, minutes: Number(e.target.value) })} /></label><label>复盘日期<input type="date" required value={preview.reviewDay} onChange={e => setPreview({ ...preview, reviewDay: e.target.value })} /></label></div>
      <p>验收：{preview.suggestion.successCriteria}</p>
      <div className="experience-suggestion-actions"><button type="button" className="btn" disabled={pending} onClick={() => setPreview(null)}>取消</button><button className="btn btn-primary" disabled={pending || disabled || report.stale || report.incomplete}>{pending ? "正在保存…" : "确认加入"}</button></div>
    </form>}
    <details className="experience-followup experience-outline-section" open>
      <summary><MessageSquare size={18} />追问、纠正与结果复盘</summary>
      {!!report.questions.length && <div className="experience-open-questions"><p>还需要核实</p>{report.questions.map((q, i) => <button className="experience-question-link" key={i} disabled={pending} onClick={() => { setKind("question"); setText(`${q}\n我的补充：`); focusFollowup(); }}>{q}</button>)}</div>}
      <form onSubmit={e => { e.preventDefault(); void act(async () => {
        const selected = savedSuggestions.find(s => s.id === resultId);
        const r = await experienceRequest<ExperienceRecord>("/followup", { id: record.id, version: record.version, kind, text, reportId: kind === "result" ? selected?.reportId : report.id, ...(kind === "result" ? { suggestionId: resultId } : {}) });
        onRecord(r); setText(""); setNotice("补充已本地保存。点击更新分析，新报告会依据你的补充复盘，旧版本仍保留。");
      }); }}>
        <label>本次补充类型<select value={kind} onChange={e => setKind(e.target.value as typeof kind)}><option value="question">追问 / 补充情境</option><option value="correction">纠正分析中的误解</option><option value="result">提交实际执行结果</option></select></label>
        {kind === "result" && <label>要复盘的建议<select required value={resultId} onChange={e => setResultId(e.target.value)}><option value="">请选择建议</option>{savedSuggestions.map(s => <option key={s.id} value={s.id}>{s.title} · {s.reviewDay}</option>)}</select></label>}
        <label htmlFor="experience-followup-text">{kind === "result" ? "做了什么？结果怎样？与预期有什么差异？" : "哪里不准确？还有哪些情境或问题？"}</label>
        <textarea id="experience-followup-text" required maxLength={6000} value={text} onChange={e => setText(e.target.value)} placeholder={kind === "result" ? "记录实际过程、结果和阻碍，不必写成好看的结论。" : "写下问题或纠正。会作为用户记录，加入下一次分析的原文依据。"} />
        <div className="experience-suggestion-actions"><button className="btn" disabled={disabled || pending || !text.trim() || report.incomplete}>{pending ? "正在保存…" : "保存补充"}</button><button type="button" className="btn btn-primary" disabled={disabled || pending || !!text.trim()} onClick={onAnalyze}>更新分析</button></div>
        <p className="experience-mini-hint">先保存补充，再确认更新分析。保存不消耗 AI，不会自动写入其他模块。</p>
      </form>
      {error && <p className="experience-file-error" role="alert">{error}</p>}{notice && <p className="experience-review-notice" role="status">{notice}</p>}
      {!!record.followups?.length && <details className="experience-review-section"><summary>补充与结果记录 <span>{record.followups.length} 条</span></summary>{record.followups.map(f => <article className="experience-followup-entry" key={f.id}><strong>{f.kind === "result" ? "实际结果" : f.kind === "correction" ? "用户纠正" : "用户追问"}</strong><small>{new Date(f.createdAt).toLocaleString()} · 所属分析 {f.reportId.slice(0, 8)}</small><p>{f.text}</p></article>)}</details>}
    </details>
  </div>;
}
