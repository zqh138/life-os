import type { IncomingMessage, ServerResponse } from "node:http";
import Busboy from "busboy";
import type { DatabaseSync } from "node:sqlite";
import type {
  ExperienceModels,
  ExperienceAnalysisOptions,
  ExperienceRecord,
} from "../src/lib/experiences.ts";
import { EXPERIENCE_LIMITS } from "../src/lib/experiences.ts";
import { ExperienceStore, validId } from "./experience-store.ts";
import { ExperienceJobs } from "./experience-ai.ts";
import { ExperienceBackups } from "./experience-backup.ts";
import { addFollowup, adoptSuggestion, contextFresh, contextSelection } from "./experience-review.ts";

const send = (res: ServerResponse, status: number, data: unknown) => {
  if (!res.headersSent && !res.destroyed) {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(data));
  }
};
async function body(req: IncomingMessage, limit = 1024 * 1024) {
  const chunks: Buffer[] = [];
  let count = 0;
  const timer = setTimeout(
    () => req.destroy(new Error("请求上传超时")),
    30_000,
  );
  try {
    for await (const chunk of req) {
      count += chunk.length;
      if (count > limit) {
        req.destroy();
        throw new Error("请求体超出上限");
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  } finally {
    clearTimeout(timer);
  }
}
export async function multipart(req: IncomingMessage) {
  return new Promise<{
    fields: Record<string, string>;
    files: { name: string; bytes: Buffer; personal: boolean }[];
  }>((resolve, reject) => {
    const parser = Busboy({
      headers: req.headers,
      defParamCharset: "utf8",
      limits: {
        files: EXPERIENCE_LIMITS.files,
        fileSize: EXPERIENCE_LIMITS.fileBytes,
        fields: 12,
        fieldSize: 100_000,
        parts: 20,
      },
    });
    const files: { name: string; bytes: Buffer; personal: boolean }[] = [];
    const fields: Record<string, string> = {};
    let total = 0;
    let failure = "";
    let settled = false;
    const timer = setTimeout(() => {
      failure = "上传超过 30 秒，请拆分素材后重试";
      parser.destroy(new Error(failure));
      req.unpipe(parser);
      reject(new Error(failure));
      settled = true;
    }, 30_000);
    parser.on("field", (name, value, info) => {
      if (info.valueTruncated) failure = "文字字段超出上限";
      fields[name] = value;
    });
    parser.on("file", (_name, stream, info) => {
      const chunks: Buffer[] = [];
      let size = 0;
      stream.on("data", (chunk: Buffer) => {
        size += chunk.length;
        total += chunk.length;
        if (total > EXPERIENCE_LIMITS.batchBytes)
          failure = "一批素材不能超过 50MB";
        if (!failure) chunks.push(chunk);
      });
      stream.on("limit", () => {
        failure = `${info.filename} 超过 20MB`;
      });
      stream.on("end", () => {
        if (!failure && size)
          files.push({
            name: info.filename,
            bytes: Buffer.concat(chunks),
            personal: false,
          });
      });
      stream.on("error", (error) => {
        failure = error.message;
      });
    });
    parser.on("filesLimit", () => {
      failure = "每批最多 5 个文件";
    });
    parser.on("partsLimit", () => {
      failure = "上传字段过多";
    });
    parser.on("fieldsLimit", () => {
      failure = "上传字段过多";
    });
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error || failure) reject(error ?? new Error(failure));
      else {
        files.forEach((f) => {
          f.personal = fields.personal === "true";
        });
        resolve({ files, fields });
      }
    };
    parser.on("close", () => finish());
    parser.on("error", (error) =>
      finish(error instanceof Error ? error : new Error(String(error))),
    );
    req.once("aborted", () => finish(new Error("上传已取消")));
    req.pipe(parser);
  });
}
export function exportExperienceMarkdown(
  record: ExperienceRecord,
  reportId?: string,
) {
  const report = reportId
    ? record.reports.find((r) => r.id === reportId)
    : record.reports[0];
  if (reportId && !report) throw new Error("所选分析版本不存在");
  const out = [
    `# ${record.title}`,
    "",
    `日期：${record.day}`,
    `项目：${record.projectName || "未关联"}`,
    "",
    "## 用户描述",
    record.note || "未填写",
    "",
    "## 原素材与识别文字",
  ];
  for (const s of record.sources)
    out.push(
      `### ${s.label}（${s.confirmed ? "已确认" : "未确认"}；${s.personal ? "个人素材" : "参考资料"}）`,
      s.text,
      "",
    );
  if (report) {
    out.push(
      "## AI 分析（推测，不是事实或诊断）",
      ...(report.incomplete
        ? ["> 依据不完整，请重新分析。"]
        : report.stale
          ? ["> 素材已经变化，这是旧版本分析，请核对后重新分析。"]
          : []),
      report.summary,
      ...report.warnings.map((w) => `> ${w}`),
      "",
    );
    for (const f of report.findings)
      out.push(
        `### ${f.title}`,
        f.detail,
        ...f.citations.map(
          (c) =>
            `- 依据：${c.label}（${c.confirmed ? "已确认" : "未确认"}）\n  ${c.quote}`,
        ),
        "",
      );
    if (report.review) {
      out.push("## 素材覆盖（片段数，不是理解率）", ...report.review.coverage.map(c => `- ${c.label}：${c.included}/${c.available} · ${c.reason}`), `\n模型：${report.review.model}`);
      for (const [title, blocks] of [["材料事实（资料陈述，非独立验证）", report.review.facts], ["可能原因", report.review.causes], ["替代解释", report.review.alternatives], ["历史变化", report.review.changes]] as const) {
        out.push(`\n## ${title}`, ...(blocks.length ? blocks.flatMap(f => [`### ${f.title}`, f.detail, ...f.citations.map(c => `- ${c.label}：${c.quote}`)]) : ["依据不足，尚不能判断"]));
      }
      out.push("\n## 可验证建议", ...report.review.suggestions.flatMap(s => [`### ${s.title}`, s.detail, ...s.steps.map((step, i) => `${i + 1}. ${step}`), `验收：${s.successCriteria}`, `预计 ${s.minutes} 分钟；复盘：${s.reviewDay}`, ...s.citations.map(c => `- ${c.label}：${c.quote}`)]));
      out.push("\n## 选定关联资料快照", ...report.review.context.flatMap(c => [`### ${c.source.label}`, c.source.text]));
    }
    out.push(
      "## 待核实",
      ...report.questions.map((q) => `- ${q}`),
      "",
      "## 下一步建议",
      ...report.nextSteps.map((q) => `- ${q}`),
      "",
      "## 公开参考资料",
      ...report.external.map(
        (s) =>
          `- ${s.title} — ${s.url}（${s.mode === "page" ? "已读取网页" : "仅搜索摘要"}；${new Date(s.fetchedAt).toISOString()}）\n  ${s.excerpt}`,
      ),
    );
  }
  out.push("\n## 用户补充与实际结果", ...(record.followups ?? []).map(f => `- ${new Date(f.createdAt).toISOString()} · ${f.kind} · 分析 ${f.reportId}\n  ${f.text}`));
  out.push("\n## 用户确认的采纳记录", ...(record.adoptions ?? []).map(a => `- ${a.target} #${a.entityId} · 建议 ${a.suggestionId}${a.restored ? "（恢复的历史关联，未验证目标实体）" : ""}`));
  return out.join("\n");
}
export class ExperienceApi {
  store: ExperienceStore;
  jobs: ExperienceJobs;
  backups: ExperienceBackups;
  constructor(db: DatabaseSync, directory: string) {
    this.store = new ExperienceStore(db, directory);
    this.jobs = new ExperienceJobs(this.store);
    this.backups = new ExperienceBackups(this.store);
  }
  async handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    const operation = url.pathname.slice("/api/experiences".length) || "/";
    try {
      if (req.method === "GET") {
        if (operation === "/") {
          const all = this.store.all();
          const query = (url.searchParams.get("q") ?? "")
            .toLowerCase()
            .slice(0, 100);
          const project = url.searchParams.get("projectId");
          if (project !== null && !/^\d+$/.test(project)) throw new Error("项目编号无效");
          const filtered = all.filter((r) =>
            (project === null || r.projectId === Number(project)) && `${r.title} ${r.note} ${r.projectName}`
              .toLowerCase()
              .includes(query),
          );
          const offset = Math.max(
            0,
            Number(url.searchParams.get("offset")) || 0,
          );
          const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 40));
          const items = filtered
            .slice(offset, offset + limit)
            .map(({ sources: _s, reports: _r, ...r }) => ({
              ...r,
              reports: [],
              sources: [],
            }));
          send(res, 200, { items, total: filtered.length });
          return;
        }
        if (operation === "/detail") {
          const record = this.store.get(url.searchParams.get("id") ?? "");
          record.reports.forEach(report => { if (!contextFresh(this.store.db, report)) report.stale = true; });
          send(res, 200, record);
          return;
        }
        if (operation === "/file") {
          const f = this.store.file(
            url.searchParams.get("record") ?? "",
            url.searchParams.get("file") ?? "",
            url.searchParams.get("preview") === "1",
          );
          const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
          const start = range ? Number(range[1]) : 0;
          const end = range && range[2] ? Number(range[2]) : f.bytes.length - 1;
          if (start < 0 || end < start || end >= f.bytes.length) {
            res.writeHead(416, {
              "Content-Range": `bytes */${f.bytes.length}`,
            });
            res.end();
            return;
          }
          res.writeHead(range ? 206 : 200, {
            "Content-Type": f.mime,
            "Content-Disposition": `${url.searchParams.get("download") ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
            "Accept-Ranges": "bytes",
            "Content-Length": end - start + 1,
            ...(range
              ? { "Content-Range": `bytes ${start}-${end}/${f.bytes.length}` }
              : {}),
          });
          res.end(f.bytes.subarray(start, end + 1));
          return;
        }
        if (operation === "/export") {
          const r = this.store.get(url.searchParams.get("id") ?? "");
          r.reports.forEach(report => { if (!contextFresh(this.store.db, report)) report.stale = true; });
          const md = exportExperienceMarkdown(
            r,
            url.searchParams.get("report") ?? undefined,
          );
          res.writeHead(200, {
            "Content-Type": "text/markdown; charset=utf-8",
            "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${r.title}.md`)}`,
            "Cache-Control": "no-store",
          });
          res.end(md);
          return;
        }
        if (operation === "/backup") {
          const zip = this.backups.export();
          res.writeHead(200, {
            "Content-Type": "application/zip",
            "Content-Disposition": `attachment; filename="life-os-experiences-${new Date().toISOString().slice(0, 10)}.zip"`,
            "Cache-Control": "no-store",
          });
          res.end(zip);
          return;
        }
        throw new Error("未知经历接口");
      }
      if (req.method !== "POST") throw new Error("不支持的请求方式");
      if (operation === "/import-preview") {
        if (this.jobs.busy)
          throw new Error("请先取消或等待 AI 处理完成再导入备份");
        send(
          res,
          200,
          this.backups.preview(await body(req, 200 * 1024 * 1024)),
        );
        return;
      }
      if (operation === "/upload") {
        const data = await multipart(req);
        const id = data.fields.id;
        if (!validId(id)) throw new Error("请先保存经历");
        this.jobs.cancel(id);
        send(
          res,
          200,
          this.store.attach(id, Number(data.fields.version), data.files),
        );
        return;
      }
      const data = JSON.parse((await body(req)).toString("utf8")) as Record<
        string,
        unknown
      >;
      const id = typeof data.id === "string" ? data.id : "";
      const version = Number(data.version);
      if (operation === "/create") {
        send(res, 200, this.store.create(data));
        return;
      }
      if (operation === "/update") {
        this.jobs.cancel(id);
        send(res, 200, this.store.update(id, version, data));
        return;
      }
      if (operation === "/delete") {
        this.jobs.cancel(id);
        this.store.delete(id, version);
        send(res, 200, { ok: true });
        return;
      }
      if (operation === "/followup") {
        this.jobs.cancel(id);
        send(res, 200, addFollowup(this.store, id, version, data));
        return;
      }
      if (operation === "/adopt") {
        send(res, 200, adoptSuggestion(this.store, id, version, data));
        return;
      }
      if (operation === "/cancel") {
        this.jobs.cancel(id);
        send(res, 200, { ok: true });
        return;
      }
      if (operation === "/analyze") {
        const cfg = data.models as ExperienceModels;
        const options = data.options as ExperienceAnalysisOptions;
        if (
          !cfg?.text ||
          !options ||
          !["current", "project", "selected", "all"].includes(options.scope) ||
          !Array.isArray(options.selectedIds) ||
          options.selectedIds.length > 100 ||
          options.selectedIds.some((value) => !validId(value)) ||
          typeof options.web !== "boolean" ||
          typeof options.topic !== "string"
        )
          throw new Error("分析配置无效");
        contextSelection(options);
        const jobId = this.jobs.start(id, version, cfg, options);
        send(res, 200, { jobId });
        return;
      }
      if (operation === "/import-cancel") {
        this.backups.cancel(String(data.token));
        send(res, 200, { ok: true });
        return;
      }
      if (operation === "/import") {
        if (this.jobs.busy) throw new Error("请等待或取消正在执行的 AI 处理");
        if (data.confirmed !== true) throw new Error("请确认导入预览");
        send(res, 200, this.backups.restore(String(data.token)));
        return;
      }
      throw new Error("未知经历接口");
    } catch (e) {
      send(res, 400, { error: e instanceof Error ? e.message : String(e) });
    }
  }
}
