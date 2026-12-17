import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import type { ExperienceRecord } from "../src/lib/experiences.ts";
import { validateReviewExtension } from "./experience-review.ts";
import {
  ExperienceStore,
  hashBytes,
  validId,
  validDay,
} from "./experience-store.ts";

const MAX_BACKUP = 200 * 1024 * 1024;
interface Manifest {
  format: "life-os-experiences";
  version: 1;
  createdAt: number;
  records: ExperienceRecord[];
  files: Record<string, string>;
}
const keys = (value: object, allowed: string) => {
  if (Object.keys(value).some((key) => !allowed.split(" ").includes(key)))
    throw new Error("备份含未知字段；配置和密钥不能导入经历库");
};
const text = (value: unknown, limit = 3000) =>
  typeof value === "string" && value.length <= limit;
const texts = (value: unknown, count = 10) =>
  Array.isArray(value) && value.length <= count && value.every((v) => text(v));
export interface ExperienceRestorePreview {
  token: string;
  added: number;
  conflicts: number;
  deleted: number;
  files: number;
  expiresAt: number;
  titles: string[];
}
export class ExperienceBackups {
  store: ExperienceStore;
  private previews = new Map<
    string,
    {
      manifest: Manifest;
      archive: Record<string, Uint8Array>;
      snapshot: string;
      view: ExperienceRestorePreview;
    }
  >();
  constructor(store: ExperienceStore) {
    this.store = store;
  }
  export(): Uint8Array {
    const records = this.store.all();
    const entries: Record<string, Uint8Array> = {};
    const files: Record<string, string> = {};
    let total = 0;
    if (records.length > 2000)
      throw new Error("经历超过 2000 条，完整备份暂超上限；不会截断资料");
    for (const r of records)
      for (const f of r.files)
        for (const id of [f.id, f.preview].filter((v): v is string => !!v)) {
          if (files[id]) continue;
          const bytes = readFileSync(this.store.path(id));
          total += bytes.length;
          if (id === f.id && hashBytes(bytes) !== f.hash)
            throw new Error(`${f.name} 原文件校验失败，不能生成“完整”备份`);
          if (total > MAX_BACKUP - 10 * 1024 * 1024)
            throw new Error(
              "经历素材超过 190MB，完整备份暂超上限；请勿删除资料，联系维护者扩展流式备份",
            );
          entries[`files/${id}`] = bytes;
          files[id] = hashBytes(bytes);
        }
    const manifest: Manifest = {
      format: "life-os-experiences",
      version: 1,
      createdAt: Date.now(),
      records,
      files,
    };
    entries["manifest.json"] = strToU8(JSON.stringify(manifest));
    total += entries["manifest.json"].length;
    if (total > MAX_BACKUP) throw new Error("备份超过 200MB 上限");
    return zipSync(entries, { level: 0 });
  }
  preview(bytes: Uint8Array): ExperienceRestorePreview {
    for (const [token, p] of this.previews)
      if (p.view.expiresAt < Date.now()) this.previews.delete(token);
    if (this.previews.size >= 2)
      throw new Error("已有两个导入预览，请完成或取消后再导入");
    if (bytes.length > MAX_BACKUP) throw new Error("备份不能超过 200MB");
    let size = 0;
    const names = new Set<string>();
    const archive = unzipSync(bytes, {
      filter: (entry) => {
        if (
          names.has(entry.name) ||
          (entry.name !== "manifest.json" &&
            !/^files\/[a-f0-9-]{36}$/.test(entry.name))
        )
          throw new Error("备份含重复、越界或未知路径");
        names.add(entry.name);
        size += entry.originalSize;
        if (names.size > 5000 || size > MAX_BACKUP)
          throw new Error("备份展开后超出安全上限");
        return true;
      },
    });
    if (
      !archive["manifest.json"] ||
      archive["manifest.json"].length > 10 * 1024 * 1024
    )
      throw new Error("缺少有效备份清单");
    const manifest = JSON.parse(
      strFromU8(archive["manifest.json"]),
    ) as Manifest;
    keys(manifest, "format version createdAt records files");
    if (
      manifest.format !== "life-os-experiences" ||
      manifest.version !== 1 ||
      !Array.isArray(manifest.records) ||
      manifest.records.length > 2000 ||
      !manifest.files ||
      typeof manifest.files !== "object"
    )
      throw new Error("不是支持的经历库备份");
    const ids = new Set<string>();
    const referencedFiles = new Set<string>();
    for (const r of manifest.records) {
      keys(
        r,
        "id demo title day note projectId projectName version createdAt updatedAt files sources reports status progress error followups adoptions",
      );
      // Deliberately strict: importing a foreign JSON blob must not bypass API invariants.
      if (
        !validId(r.id) ||
        (r.demo !== undefined && r.demo !== true) ||
        ids.has(r.id) ||
        typeof r.title !== "string" ||
        !r.title.trim() ||
        r.title.length > 100 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(r.day) ||
        typeof r.note !== "string" ||
        r.note.length > 20_000 ||
        !Number.isSafeInteger(r.version) ||
        r.version < 1 ||
        !Number.isFinite(r.createdAt) ||
        !Number.isFinite(r.updatedAt) ||
        !Array.isArray(r.files) ||
        r.files.length > 50 ||
        !Array.isArray(r.sources) ||
        r.sources.length > 1200 ||
        !Array.isArray(r.reports) ||
        r.reports.length > 20
      )
        throw new Error("备份经历结构无效");
      ids.add(r.id);
      if (
        !validDay(r.day) ||
        !text(r.projectName, 1000) ||
        !text(r.progress) ||
        (r.error !== undefined && !text(r.error))
      )
        throw new Error("经历字段无效");
      const fileIds = new Set<string>();
      for (const f of r.files) {
        keys(
          f,
          "id name bytes mime hash kind personal status error preview pages",
        );
        if (
          !validId(f.id) ||
          fileIds.has(f.id) ||
          !["image", "pdf", "audio", "document"].includes(f.kind) ||
          typeof f.name !== "string" ||
          f.name.length > 180 ||
          typeof f.mime !== "string" ||
          !/^[\w.+-]+\/[\w.+-]+$/.test(f.mime) ||
          typeof f.personal !== "boolean" ||
          !Number.isFinite(f.bytes) ||
          f.bytes > 20 * 1024 * 1024
        )
          throw new Error("文件元数据无效");
        fileIds.add(f.id);
        if (
          f.bytes < 1 ||
          !["saved", "ready", "waiting-config", "failed"].includes(f.status) ||
          (f.error !== undefined && !text(f.error)) ||
          (f.pages !== undefined &&
            (!Number.isSafeInteger(f.pages) || f.pages < 1 || f.pages > 50))
        )
          throw new Error("文件状态无效");
        for (const id of [f.id, f.preview].filter((v): v is string => !!v)) {
          if (
            !validId(id) ||
            !archive[`files/${id}`] ||
            manifest.files[id] !== hashBytes(archive[`files/${id}`])
          )
            throw new Error("备份文件缺失或 SHA-256 校验失败");
          referencedFiles.add(id);
        }
        if (
          f.hash !== manifest.files[f.id] ||
          f.bytes !== archive[`files/${f.id}`].length
        )
          throw new Error("文件清单不匹配");
      }
      const sourceIds = new Set<string>();
      for (const s of r.sources) {
        keys(
          s,
          "id recordId fileId label text originalText page start end confirmed personal method revision",
        );
        if (
          !validId(s.id) ||
          sourceIds.has(s.id) ||
          s.recordId !== r.id ||
          (s.fileId && !fileIds.has(s.fileId)) ||
          typeof s.text !== "string" ||
          s.text.length > 120_000 ||
          typeof s.originalText !== "string" ||
          s.originalText.length > 120_000 ||
          typeof s.label !== "string" ||
          typeof s.confirmed !== "boolean" ||
          typeof s.personal !== "boolean" ||
          !Number.isSafeInteger(s.revision) ||
          !["user", "text", "pdf", "docx", "vision", "transcription"].includes(
            s.method,
          ) ||
          (s.page !== undefined &&
            (!Number.isSafeInteger(s.page) || s.page < 1 || s.page > 50)) ||
          (s.start !== undefined &&
            (!Number.isFinite(s.start) || s.start < 0 || s.start > 600))
        )
          throw new Error("素材片段结构无效");
        sourceIds.add(s.id);
        if (
          s.revision < 1 ||
          !text(s.label, 1000) ||
          (s.end !== undefined &&
            (s.start === undefined ||
              !Number.isFinite(s.end) ||
              s.end < s.start ||
              s.end > 601))
        )
          throw new Error("片段时长或版本无效");
      }
      for (const report of r.reports) {
        keys(
          report,
          "id createdAt sourceVersion scope scopeIds sourceRefs summary findings questions nextSteps materials external warnings incomplete stale review",
        );
        if (
          !validId(report.id) ||
          typeof report.summary !== "string" ||
          !Array.isArray(report.findings) ||
          !Array.isArray(report.scopeIds) ||
          !Array.isArray(report.sourceRefs) ||
          !Array.isArray(report.questions) ||
          !Array.isArray(report.nextSteps) ||
          !Array.isArray(report.external) ||
          !Array.isArray(report.materials) ||
          !Array.isArray(report.warnings)
        )
          throw new Error("报告版本结构无效");
        if (
          !Number.isFinite(report.createdAt) ||
          !Number.isSafeInteger(report.sourceVersion) ||
          report.sourceVersion < 1 ||
          !["current", "project", "selected", "all"].includes(report.scope) ||
          !text(report.summary) ||
          !texts(report.questions) ||
          !texts(report.nextSteps, 5) ||
          !texts(report.materials) ||
          !texts(report.warnings, 100) ||
          report.scopeIds.some((id) => !validId(id)) ||
          report.sourceRefs.length > 80 ||
          report.findings.length > 8 ||
          report.external.length > 3 ||
          (report.stale !== undefined && typeof report.stale !== "boolean") ||
          (report.incomplete !== undefined &&
            typeof report.incomplete !== "boolean")
        )
          throw new Error("报告字段超出上限或无效");
        for (const ref of report.sourceRefs) {
          keys(ref, "id revision");
          if (
            !validId(ref.id) ||
            !Number.isSafeInteger(ref.revision) ||
            ref.revision < 1
          )
            throw new Error("报告引用版本无效");
        }
        for (const f of report.findings) {
          keys(f, "title detail aboutUser citations");
          if (
            !text(f.title, 180) ||
            !text(f.detail) ||
            typeof f.aboutUser !== "boolean" ||
            !Array.isArray(f.citations) ||
            f.citations.length < 1 ||
            f.citations.length > 6
          )
            throw new Error("报告内容无效");
          for (const c of f.citations) {
            keys(c, "sourceId recordId quote label confirmed");
            if (
              !validId(c.sourceId) ||
              !validId(c.recordId) ||
              !report.scopeIds.includes(c.recordId) ||
              !text(c.quote, 1000) ||
              !c.quote ||
              !text(c.label, 1000) ||
              typeof c.confirmed !== "boolean"
            )
              throw new Error("报告引文无效");
          }
        }
        // Reject executable schemes. Sources are information, never arbitrary rendered HTML.
        for (const source of report.external) {
          keys(source, "title url excerpt fetchedAt mode");
          if (
            !/^https?:\/\//.test(source.url) ||
            !text(source.url, 2048) ||
            !text(source.title, 1000) ||
            !text(source.excerpt, 6000) ||
            !Number.isFinite(source.fetchedAt) ||
            !["page", "snippet"].includes(source.mode)
          )
            throw new Error("外部来源无效");
          const url = new URL(source.url);
          if (url.username || url.password)
            throw new Error("外部网址不能包含凭据");
        }
      }
    }
    if (
      Object.keys(manifest.files).length !== referencedFiles.size ||
      [...names].some(
        (name) =>
          name !== "manifest.json" && !referencedFiles.has(name.slice(6)),
      )
    )
      throw new Error("备份含未声明文件");
    manifest.records.forEach(validateReviewExtension);
    const current = new Set(this.store.all().map((r) => r.id));
    const candidates = manifest.records.filter(
      (r) => !current.has(r.id) && !this.store.isDeleted(r.id),
    );
    const view = {
      token: randomUUID(),
      added: candidates.length,
      conflicts: manifest.records.filter((r) => current.has(r.id)).length,
      deleted: manifest.records.filter((r) => this.store.isDeleted(r.id))
        .length,
      files: referencedFiles.size,
      expiresAt: Date.now() + 5 * 60_000,
      titles: candidates.map((r) => r.title),
    };
    this.previews.set(view.token, {
      manifest,
      archive,
      snapshot: this.snapshot(),
      view,
    });
    return view;
  }
  cancel(token: string) {
    this.previews.delete(token);
  }
  private snapshot() {
    return hashBytes(Buffer.from(JSON.stringify(this.store.all())));
  }
  restore(token: string) {
    const p = this.previews.get(token);
    if (!p || p.view.expiresAt < Date.now()) {
      this.previews.delete(token);
      throw new Error("预览已过期，请重新选择备份");
    }
    if (this.snapshot() !== p.snapshot)
      throw new Error("预览后经历库发生变化，请重新预览");
    this.previews.delete(token);
    const currentIds = new Set(this.store.all().map((r) => r.id));
    const added = p.manifest.records.filter(
      (r) => !currentIds.has(r.id) && !this.store.isDeleted(r.id),
    );
    const written: string[] = [];
    // Conflicting records are deliberately kept locally. Imported reports must
    // be checked against those retained sources, not the discarded ZIP copies.
    const merged = [...this.store.all(), ...added];
    const sources = new Map(
      merged.flatMap((record) =>
        record.sources.map((source) => [source.id, source] as const),
      ),
    );
    const mergedIds = new Set(merged.map((record) => record.id));
    for (const record of added) {
      record.adoptions?.forEach(a => { a.restored = true; });
      for (const report of record.reports) {
        if (report.review?.context.length) report.stale = true;
        const missing =
          report.scopeIds.some((id) => !mergedIds.has(id)) ||
          report.sourceRefs.some((ref) => !sources.has(ref.id));
        const stale = report.sourceRefs.some(
          (ref) => sources.get(ref.id)?.revision !== ref.revision,
        );
        const invalidQuote =
          !stale &&
          [...report.findings, ...(report.review ? [...report.review.facts, ...report.review.causes, ...report.review.alternatives, ...report.review.changes, ...report.review.suggestions] : [])].some((finding) =>
            finding.citations.some((citation) => {
              const source = sources.get(citation.sourceId) ?? report.review?.context.find(c => c.source.id === citation.sourceId)?.source;
              return (
                !source ||
                source.recordId !== citation.recordId ||
                !source.text.includes(citation.quote)
              );
            }),
          );
        if (missing || invalidQuote) {
          report.summary =
            "恢复后的引用来源缺失或无法核对，分析依据不完整。请重新分析。";
          report.findings = [];
          report.review = undefined;
          report.questions = [];
          report.nextSteps = [];
          report.materials = [];
          report.external = [];
          report.sourceRefs = [];
          report.scopeIds = report.scopeIds.filter((id) => mergedIds.has(id));
          report.warnings = ["无法核对的派生内容已清除"];
          report.incomplete = true;
        } else if (stale) report.stale = true;
      }
    }
    try {
      for (const r of added)
        for (const f of r.files)
          for (const id of [f.id, f.preview].filter((v): v is string => !!v)) {
            if (existsSync(this.store.path(id))) {
              if (
                hashBytes(readFileSync(this.store.path(id))) !==
                p.manifest.files[id]
              )
                throw new Error("文件编号冲突，未覆盖当前素材");
            } else {
              this.store.put(p.archive[`files/${id}`], id);
              written.push(id);
            }
          }
      this.store.db.exec("BEGIN IMMEDIATE");
      try {
        for (const r of added) {
          // Project numeric IDs are machine-local; rebind only by a unique exact title.
          const projects = this.store.db
            .prepare("SELECT id FROM projects WHERE title=?")
            .all(r.projectName);
          r.projectId =
            r.projectName && projects.length === 1
              ? Number(projects[0]!.id)
              : null;
          r.status = "saved";
          r.progress = "从备份恢复；没有自动调用 AI";
          r.error = undefined;
          // Whitelist aggregate keys: never store a hidden configuration field from an import.
          this.store.save({
            id: r.id,
            ...(r.demo ? { demo: true } : {}),
            title: r.title,
            day: r.day,
            projectId: r.projectId,
            projectName: r.projectName,
            note: r.note,
            version: r.version,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
            files: r.files,
            sources: r.sources,
            reports: r.reports,
            ...(r.followups ? { followups: r.followups } : {}),
            ...(r.adoptions ? { adoptions: r.adoptions } : {}),
            status: r.status,
            progress: r.progress,
          });
        }
        this.store.reconcile();
        this.store.db.exec("COMMIT");
      } catch (e) {
        this.store.db.exec("ROLLBACK");
        throw e;
      }
    } catch (e) {
      written.forEach((id) => this.store.removeFile(id));
      throw e;
    }
    return {
      added: added.length,
      conflicts: p.view.conflicts,
      deleted: p.view.deleted,
    };
  }
}
