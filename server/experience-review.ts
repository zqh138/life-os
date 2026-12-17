import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { ExperienceAnalysisOptions, ExperienceContextKind, ExperienceContextRef, ExperienceRecord, ExperienceReport, ExperienceReview } from "../src/lib/experiences.ts";
import { ExperienceStore, validDay } from "./experience-store.ts";

const definitions = {
  action: { table: "actions", label: "行动 / 执行记录", columns: "id,title,status,minutes,notes,done_at,updated_at" },
  decision: { table: "decisions", label: "决策", columns: "id,question,conclusion,reason,hypothesis,expected_result,actual_result,process_review,outcome_factors,updated_at" },
  principle: { table: "principles", label: "原则", columns: "id,title,note,trigger_text,action_text,boundary_text,evidence_text,success_criteria,lifecycle_status,updated_at" },
} as const;
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const validTarget = (v: unknown): v is ExperienceContextKind => ["action", "decision", "principle"].includes(String(v));
export function contextSelection(options: ExperienceAnalysisOptions) {
  const c = options.context ?? { actions: [], decisions: [], principles: [] };
  if (!c || Object.keys(c).some(k => !["actions", "decisions", "principles"].includes(k)) ||
    [c.actions, c.decisions, c.principles].some(ids => !Array.isArray(ids) || ids.some(id => !Number.isSafeInteger(id) || id < 1)) ||
    c.actions.length + c.decisions.length + c.principles.length > 20)
    throw new Error("相关记录最多选择 20 条，且必须是有效编号");
  return c;
}
export function selectContext(db: DatabaseSync, recordId: string, options: ExperienceAnalysisOptions): ExperienceContextRef[] {
  const c = contextSelection(options);
  const selected = { action: c.actions, decision: c.decisions, principle: c.principles };
  return (Object.keys(selected) as ExperienceContextKind[]).flatMap(kind => [...new Set(selected[kind])].map(id => {
    const d = definitions[kind];
    const row = db.prepare(`SELECT ${d.columns} FROM ${d.table} WHERE id=?`).get(id);
    if (!row) throw new Error(`所选${d.label} #${id} 已不存在，请重新选择`);
    const title = String(row.title ?? row.question).slice(0, 180);
    // No chat, keys, AI advice, or unselected rows enter this snapshot.
    const fullText = JSON.stringify(row);
    const text = fullText.length <= 5000 ? fullText : `${fullText.slice(0, 4900)}\n[记录过长：仅发送前 4900 字，未发送部分不能用于判断。]`;
    return { kind, id, title, fingerprint: digest(row), source: {
      id: randomUUID(), recordId, label: `${d.label} #${id} · ${title}`, text, originalText: text,
      method: "user" as const, revision: 1, confirmed: true, personal: true,
    } };
  }));
}
export function contextFresh(db: DatabaseSync, report: ExperienceReport) {
  return (report.review?.context ?? []).every(ref => {
    const d = definitions[ref.kind];
    try { const row = db.prepare(`SELECT ${d.columns} FROM ${d.table} WHERE id=?`).get(ref.id); return !!row && digest(row) === ref.fingerprint; }
    catch { return false; }
  });
}
export function reportFresh(store: ExperienceStore, record: ExperienceRecord, report: ExperienceReport) {
  if (report.stale || report.incomplete || report.sourceVersion !== record.version || !contextFresh(store.db, report)) return false;
  const sources = store.all().flatMap(r => r.sources);
  return report.sourceRefs.every(ref => sources.some(s => s.id === ref.id && s.revision === ref.revision));
}
export function reviewCoverage(records: ExperienceRecord[], selected: { id: string }[]) {
  const ids = new Set(selected.map(s => s.id));
  return records.flatMap(r => [
    ...(r.sources.some(s => !s.fileId) ? [{ label: `${r.title} · 用户记录`, available: r.sources.filter(s => !s.fileId).length, included: r.sources.filter(s => !s.fileId && ids.has(s.id)).length, reason: "用户记录；片段计数不等于内容理解率" }] : []),
    ...r.files.map(f => {
      const sources = r.sources.filter(s => s.fileId === f.id);
      return { label: f.name, available: sources.length, included: sources.filter(s => ids.has(s.id)).length,
        reason: f.status !== "ready" ? (f.error || "尚未解析") : sources.some(s => !s.confirmed) ? "识别文字待核实；未纳入片段可能超预算" : "已核实文字；片段计数不等于内容理解率" };
    }),
  ]).slice(0, 100);
}
export function addFollowup(store: ExperienceStore, id: string, version: number, input: Record<string, unknown>) {
  const r = store.get(id);
  if (r.version !== version) throw new Error("经历已变化，请刷新，输入尚未提交");
  const kind = input.kind;
  if (!["question", "correction", "result"].includes(String(kind))) throw new Error("补充类型无效");
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text || text.length > 6000) throw new Error("请填写 1–6000 字的补充");
  const report = r.reports.find(p => p.id === input.reportId);
  if (!report || report.incomplete) throw new Error("请先选择有效分析版本");
  const suggestion = report.review?.suggestions.find(s => s.id === input.suggestionId);
  if (kind === "result" && !suggestion) throw new Error("请指定需要复盘的建议");
  if ((r.followups?.length ?? 0) >= 100) throw new Error("本条经历补充已达 100 条，请新建后续经历并选入参考范围");
  const sourceId = randomUUID();
  const label = kind === "result" ? `实际结果 · ${suggestion!.title}` : kind === "correction" ? "用户纠正" : "用户追问 / 补充";
  const sourceText = kind === "result" ? `建议：${suggestion!.title}\n预期验收：${suggestion!.successCriteria}\n用户报告实际结果：${text}` : `${label}：${text}`;
  r.sources.push({ id: sourceId, recordId: r.id, label, text: sourceText, originalText: sourceText, method: "user", personal: true, confirmed: true, revision: 1 });
  r.followups = [...(r.followups ?? []), { id: randomUUID(), createdAt: Date.now(), kind: kind as "question" | "correction" | "result", text, reportId: report.id, sourceId, ...(suggestion ? { suggestionId: suggestion.id } : {}) }];
  r.version++; r.updatedAt = Date.now(); r.status = "saved"; r.progress = "补充已保存，更新分析后获得新版本"; r.error = undefined;
  r.reports.forEach(p => { p.stale = true; });
  store.save(r, version); store.invalidate(id, false);
  return r;
}
export function adoptSuggestion(store: ExperienceStore, id: string, version: number, input: Record<string, unknown>) {
  const r = store.get(id);
  const report = r.reports.find(p => p.id === input.reportId);
  const suggestion = report?.review?.suggestions.find(s => s.id === input.suggestionId);
  const target = input.target as ExperienceContextKind;
  if (input.confirmed !== true || !validTarget(target) || !report || !suggestion) throw new Error("请核对建议预览并确认加入");
  const prior = r.adoptions?.find(a => !a.restored && a.reportId === report.id && a.suggestionId === suggestion.id && a.target === target);
  if (prior) return r; // Retry after a lost response never duplicates entities.
  if (r.version !== version || !reportFresh(store, r, report)) throw new Error("依据已变化，请更新分析再确认加入；历史记录保留");
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const detail = typeof input.detail === "string" ? input.detail.trim() : "";
  const reviewDay = typeof input.reviewDay === "string" ? input.reviewDay : "";
  const minutes = Number(input.minutes);
  if (!title || title.length > 180 || !detail || detail.length > 6000 || !validDay(reviewDay) || !Number.isInteger(minutes) || minutes < 1 || minutes > 480) throw new Error("请填写标题、内容、有效复盘日期和 1–480 分钟时长");
  const reviewAt = new Date(`${reviewDay}T12:00:00`).getTime();
  const now = Date.now();
  const evidence = suggestion.citations.map(c => `${c.label}：${c.quote}`).join("\n");
  const provenance = `来自经历《${r.title}》\n记录 ${r.id} / 分析 ${report.id} / 建议 ${suggestion.id}\n步骤：\n${detail}\n验收：${suggestion.successCriteria}\n复盘日：${reviewDay}\n依据：\n${evidence}`;
  store.db.exec("BEGIN IMMEDIATE");
  try {
    let entityId: number;
    if (target === "action") {
      const project = r.projectId ? store.db.prepare("SELECT id FROM projects WHERE id=?").get(r.projectId) : undefined;
      entityId = Number(store.db.prepare("INSERT INTO actions(title,priority,minutes,energy,context,status,created_at,project_id,notes,updated_at) VALUES(?,1,?,'中','任意','todo',?,?,?,?)").run(title, minutes, now, project ? r.projectId : null, provenance, now).lastInsertRowid);
    } else if (target === "principle") {
      entityId = Number(store.db.prepare("INSERT INTO principles(title,category,note,created_at,trigger_text,action_text,boundary_text,evidence_text,success_criteria,lifecycle_status,review_due_at,updated_at) VALUES(?,'通用',?,?,?,?,'待复盘验证，不能作为定论',?,?,'draft',?,?)").run(title, provenance, now, `遇到《${r.title}》类似情境时`, detail, evidence, suggestion.successCriteria, reviewAt, now).lastInsertRowid);
    } else {
      entityId = Number(store.db.prepare("INSERT INTO decisions(question,category,conclusion,reason,created_at,experiment_status,hypothesis,expected_result,review_due_at,updated_at) VALUES(?,'通用','待决策',?,?,'draft',?,?,?,?)").run(title, provenance, now, detail, suggestion.successCriteria, reviewAt, now).lastInsertRowid);
    }
    r.adoptions = [...(r.adoptions ?? []), { reportId: report.id, suggestionId: suggestion.id, target, entityId, createdAt: now }];
    r.updatedAt = now;
    store.save(r, version);
    store.db.exec("COMMIT");
    return r;
  } catch (e) { store.db.exec("ROLLBACK"); throw e; }
}

/** Strict extension validation for backup, including all nested keys; no config/key blobs. */
export function validateReviewExtension(record: ExperienceRecord) {
  const keyCheck = (v: object, allowed: string) => { if (!v || Object.keys(v).some(k => !allowed.split(" ").includes(k))) throw new Error("复盘扩展含未知字段"); };
  const text = (v: unknown, max = 3000) => typeof v === "string" && v.length <= max;
  const uuid = (v: unknown) => typeof v === "string" && /^[a-f0-9-]{36}$/.test(v);
  const list = (v: unknown, max: number) => Array.isArray(v) && v.length <= max;
  const finding = (f: ExperienceReview["facts"][number]) => {
    if (!f || !text(f.title, 180) || !text(f.detail) || typeof f.aboutUser !== "boolean" || !list(f.citations, 6) || !f.citations.length) throw new Error("复盘发现无效");
    f.citations.forEach(c => { keyCheck(c, "sourceId recordId quote label confirmed"); if (!uuid(c.sourceId) || !uuid(c.recordId) || !text(c.quote, 1000) || !c.quote || !text(c.label, 1000) || typeof c.confirmed !== "boolean") throw new Error("复盘引文无效"); });
  };
  for (const report of record.reports) if (report.review) {
    const v = report.review;
    keyCheck(v, "facts causes alternatives changes suggestions coverage context model");
    if (!text(v.model, 200) || !list(v.context, 20) || !list(v.coverage, 100) || !list(v.suggestions, 5)) throw new Error("复盘结构无效");
    for (const blocks of [v.facts, v.causes, v.alternatives, v.changes]) {
      if (!list(blocks, 8)) throw new Error("复盘章节无效");
      blocks.forEach(f => { keyCheck(f, "title detail aboutUser citations"); finding(f); });
    }
    v.suggestions.forEach(s => { keyCheck(s, "id title detail aboutUser citations steps minutes successCriteria reviewDay"); finding(s); if (!uuid(s.id) || !list(s.steps, 8) || !s.steps.length || s.steps.some(step => !text(step, 1000)) || !text(s.successCriteria, 1000) || !Number.isInteger(s.minutes) || s.minutes < 1 || s.minutes > 480 || !validDay(s.reviewDay)) throw new Error("建议验收或日期无效"); });
    v.coverage.forEach(c => { keyCheck(c, "label available included reason"); if (!text(c.label, 1000) || !text(c.reason, 1000) || !Number.isInteger(c.available) || !Number.isInteger(c.included) || c.included < 0 || c.included > c.available) throw new Error("素材覆盖无效"); });
    v.context.forEach(c => {
      keyCheck(c, "kind id title fingerprint source");
      if (!validTarget(c.kind) || !Number.isSafeInteger(c.id) || c.id < 1 || !text(c.title, 180) || !/^[a-f0-9]{64}$/.test(c.fingerprint)) throw new Error("参考快照无效");
      keyCheck(c.source, "id recordId label text originalText method revision confirmed personal");
      const s = c.source;
      if (!uuid(s.id) || s.recordId !== record.id || !text(s.text, 5000) || s.originalText !== s.text || !text(s.label, 1000) || s.method !== "user" || s.revision !== 1 || s.confirmed !== true || s.personal !== true) throw new Error("参考快照原文无效");
    });
    for (const f of [...v.facts, ...v.causes, ...v.alternatives, ...v.changes, ...v.suggestions]) for (const c of f.citations) if (!report.scopeIds.includes(c.recordId)) throw new Error("复盘引用超出选定范围");
  }
  if (record.followups !== undefined) {
    if (!list(record.followups, 100)) throw new Error("补充记录超限");
    record.followups.forEach(f => { keyCheck(f, "id createdAt kind text reportId suggestionId sourceId"); if (!uuid(f.id) || !uuid(f.sourceId) || !uuid(f.reportId) || (f.suggestionId !== undefined && !uuid(f.suggestionId)) || !Number.isFinite(f.createdAt) || !["question", "correction", "result"].includes(f.kind) || !text(f.text, 6000)) throw new Error("补充记录无效"); });
  }
  if (record.adoptions !== undefined) {
    if (!list(record.adoptions, 300)) throw new Error("采纳记录超限");
    record.adoptions.forEach(a => { keyCheck(a, "reportId suggestionId target entityId createdAt restored"); if (!uuid(a.reportId) || !uuid(a.suggestionId) || !validTarget(a.target) || !Number.isSafeInteger(a.entityId) || a.entityId < 1 || !Number.isFinite(a.createdAt) || (a.restored !== undefined && a.restored !== true)) throw new Error("采纳记录无效"); });
  }
}
