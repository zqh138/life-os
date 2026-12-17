import { randomUUID, createHash } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  existsSync,
  unlinkSync,
  readdirSync,
  statSync,
} from "node:fs";
import { join, extname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type {
  ExperienceRecord,
  ExperienceSource,
  ExperienceFile,
} from "../src/lib/experiences.ts";
import { EXPERIENCE_LIMITS } from "../src/lib/experiences.ts";

export const hashBytes = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
export const validId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9-]{36}$/.test(value);
export const validDay = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const clean = (value: unknown, limit: number) =>
  typeof value === "string" ? value.trim().slice(0, limit) : "";

export class ExperienceStore {
  db: DatabaseSync;
  directory: string;
  private deleted: Set<string>;
  constructor(db: DatabaseSync, directory: string) {
    this.db = db;
    this.directory = directory;
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    db.exec(
      "CREATE TABLE IF NOT EXISTS experience_records (id TEXT PRIMARY KEY, version INTEGER NOT NULL, updated_at INTEGER NOT NULL, payload TEXT NOT NULL)",
    );
    const ledger = join(directory, "deleted.json");
    this.deleted = new Set(
      existsSync(ledger) ? JSON.parse(readFileSync(ledger, "utf8")) : [],
    );
    // Reconcile deletions even if an older SQLite snapshot has been restored.
    this.reconcile();
    for (const record of this.all())
      if (
        ["queued", "extracting", "analyzing", "researching"].includes(
          record.status,
        )
      ) {
        record.status = "interrupted";
        record.progress = "服务重启中断了处理；不会自动重新调用付费接口。";
        this.save(record);
      }
    // Files whose DB commit never completed are reclaimed only after a grace period.
    const used = new Set(
      this.all().flatMap((r) =>
        r.files.flatMap((f) => [f.id, f.preview].filter(Boolean)),
      ),
    );
    for (const name of readdirSync(directory))
      if (
        validId(name) &&
        !used.has(name) &&
        Date.now() - statSync(join(directory, name)).mtimeMs > 3_600_000
      )
        unlinkSync(join(directory, name));
  }
  all(): ExperienceRecord[] {
    return (
      this.db
        .prepare(
          "SELECT payload FROM experience_records ORDER BY updated_at DESC",
        )
        .all() as { payload: string }[]
    )
      .map((row) => JSON.parse(row.payload) as ExperienceRecord)
      .filter((r) => !this.deleted.has(r.id));
  }
  get(id: string): ExperienceRecord {
    if (!validId(id) || this.deleted.has(id))
      throw new Error("经历不存在或已删除");
    const row = this.db
      .prepare("SELECT payload FROM experience_records WHERE id=?")
      .get(id) as { payload: string } | undefined;
    if (!row) throw new Error("经历不存在");
    return JSON.parse(row.payload);
  }
  save(record: ExperienceRecord, expectedVersion?: number) {
    if (this.deleted.has(record.id))
      throw new Error("经历已删除，不能重新写入");
    if (expectedVersion !== undefined) {
      const result = this.db
        .prepare(
          "UPDATE experience_records SET version=?,updated_at=?,payload=? WHERE id=? AND version=?",
        )
        .run(
          record.version,
          record.updatedAt,
          JSON.stringify(record),
          record.id,
          expectedVersion,
        );
      if (!result.changes)
        throw new Error("经历已变化，请刷新后重试；不会覆盖新编辑");
    } else
      this.db
        .prepare(
          "INSERT INTO experience_records VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,updated_at=excluded.updated_at,payload=excluded.payload",
        )
        .run(
          record.id,
          record.version,
          record.updatedAt,
          JSON.stringify(record),
        );
  }
  create(input: Record<string, unknown>): ExperienceRecord {
    const title = clean(input.title, 100);
    if (!title) throw new Error("请填写经历标题");
    const day = clean(input.day, 10);
    if (!validDay(day)) throw new Error("经历日期无效");
    const now = Date.now();
    const id = randomUUID();
    const note = clean(input.note, 20_000);
    const projectId = Number(input.projectId) || null;
    const project = projectId
      ? this.db.prepare("SELECT title FROM projects WHERE id=?").get(projectId)
      : undefined;
    if (projectId && !project) throw new Error("所选项目不存在");
    const record: ExperienceRecord = {
      id,
      title,
      day,
      projectId,
      projectName: String(project?.title ?? ""),
      note,
      version: 1,
      createdAt: now,
      updatedAt: now,
      files: [],
      sources: [],
      reports: [],
      status: "saved",
      progress: "",
    };
    if (note) record.sources.push(this.noteSource(record));
    this.save(record);
    return record;
  }
  noteSource(r: ExperienceRecord): ExperienceSource {
    return {
      id: randomUUID(),
      recordId: r.id,
      label: "用户描述",
      text: r.note,
      originalText: r.note,
      method: "user",
      revision: 1,
      confirmed: true,
      personal: true,
    };
  }
  update(
    id: string,
    version: number,
    input: Record<string, unknown>,
  ): ExperienceRecord {
    const r = this.get(id);
    if (version !== r.version) throw new Error("经历已变化，请刷新后重试");
    if (typeof input.note === "string") {
      r.note = clean(input.note, 20_000);
      const source = r.sources.find((s) => s.method === "user" && !s.fileId);
      if (source) {
        source.text = r.note;
        source.originalText = r.note;
        source.revision++;
      } else if (r.note) r.sources.push(this.noteSource(r));
    }
    if (typeof input.title === "string") {
      r.title = clean(input.title, 100);
      if (!r.title) throw new Error("标题不能为空");
    }
    if (typeof input.sourceId === "string") {
      const source = r.sources.find((s) => s.id === input.sourceId);
      if (!source) throw new Error("原文片段已不存在");
      const text = clean(input.text, EXPERIENCE_LIMITS.text);
      if (!text) throw new Error("纠正内容不能为空");
      source.text = text;
      source.confirmed = input.confirmed === true;
      source.revision++;
    }
    if (
      typeof input.fileId === "string" &&
      typeof input.personal === "boolean"
    ) {
      const file = r.files.find((f) => f.id === input.fileId);
      if (!file) throw new Error("文件不存在");
      file.personal = input.personal;
      for (const s of r.sources.filter((s) => s.fileId === file.id)) {
        s.personal = file.personal;
        s.revision++;
      }
    }
    r.version++;
    r.updatedAt = Date.now();
    r.status = "saved";
    r.progress = "素材已修改，旧分析需要更新";
    r.error = undefined;
    r.reports.forEach((report) => {
      report.stale = true;
    });
    this.save(r, version);
    this.invalidate(id, false);
    return r;
  }
  path(fileId: string) {
    if (!validId(fileId)) throw new Error("无效文件编号");
    return join(this.directory, fileId);
  }
  put(bytes: Uint8Array, id: string = randomUUID()) {
    const target = this.path(id);
    const temp = `${target}.pending`;
    writeFileSync(temp, bytes, { mode: 0o600 });
    renameSync(temp, target);
    return id;
  }
  file(
    recordId: string,
    fileId: string,
    preview: boolean,
  ): { bytes: Buffer; mime: string; name: string } {
    const r = this.get(recordId);
    const f = r.files.find((item) => item.id === fileId);
    if (!f) throw new Error("文件不属于该经历");
    const bytes = readFileSync(
      this.path(preview && f.preview ? f.preview : f.id),
    );
    if (!preview && hashBytes(bytes) !== f.hash)
      throw new Error("原文件校验失败，请从完整备份恢复");
    return {
      bytes,
      mime: preview && f.preview ? "image/jpeg" : f.mime,
      name: f.name,
    };
  }
  attach(
    id: string,
    version: number,
    uploads: { name: string; bytes: Buffer; personal: boolean }[],
  ) {
    const r = this.get(id);
    if (r.version !== version) throw new Error("经历已变化，请刷新后上传");
    if (!uploads.length || uploads.length > EXPERIENCE_LIMITS.files)
      throw new Error("每批需选择 1–5 个文件");
    if (r.files.length + uploads.length > 50)
      throw new Error("一条经历最多保存 50 个文件");
    if (
      uploads.reduce((n, f) => n + f.bytes.length, 0) >
      EXPERIENCE_LIMITS.batchBytes
    )
      throw new Error("一批文件不能超过 50MB");
    const files = uploads.map((f) => ({
      ...identifyFile(f.name, f.bytes),
      id: randomUUID(),
      name: f.name.slice(0, 180),
      bytes: f.bytes.length,
      hash: hashBytes(f.bytes),
      personal: f.personal,
      status: "saved" as const,
    }));
    const written: string[] = [];
    try {
      uploads.forEach((f, i) => {
        this.put(f.bytes, files[i]!.id);
        written.push(files[i]!.id);
      });
      r.files.push(...files);
      r.version++;
      r.updatedAt = Date.now();
      r.status = "saved";
      r.reports.forEach((p) => {
        p.stale = true;
      });
      this.save(r, version);
    } catch (e) {
      written.forEach((id) => this.removeFile(id));
      throw e;
    }
    this.invalidate(id, false);
    return r;
  }
  removeFile(id: string) {
    const target = this.path(id);
    if (existsSync(target)) unlinkSync(target);
  }
  invalidate(id: string, deleted: boolean) {
    for (const r of this.all()) {
      let changed = false;
      for (const report of r.reports)
        if (report.scopeIds.includes(id)) {
          changed = true;
          if (deleted) {
            // Redact the entire derived report, not only its citation labels. No residual source prose.
            report.summary = "所引用经历已删除，分析依据不完整。请重新分析。";
            report.findings = [];
            report.review = undefined;
            report.questions = [];
            report.nextSteps = [];
            report.materials = [];
            report.external = [];
            report.sourceRefs = [];
            report.scopeIds = report.scopeIds.filter((value) => value !== id);
            report.warnings = ["原引用内容已清除"];
            report.incomplete = true;
          } else report.stale = true;
        }
      if (changed) this.save(r);
    }
  }
  delete(id: string, version: number) {
    const r = this.get(id);
    if (r.version !== version) throw new Error("经历已变化，请刷新后再删除");
    this.deleted.add(id);
    const target = join(this.directory, "deleted.json");
    writeFileSync(`${target}.pending`, JSON.stringify([...this.deleted]), {
      mode: 0o600,
    });
    renameSync(`${target}.pending`, target);
    this.db.prepare("DELETE FROM experience_records WHERE id=?").run(id);
    this.invalidate(id, true);
    r.files.forEach((f) => {
      this.removeFile(f.id);
      if (f.preview) this.removeFile(f.preview);
    });
  }
  isDeleted(id: string) {
    return this.deleted.has(id);
  }
  reconcile() {
    for (const id of this.deleted) {
      this.db.prepare("DELETE FROM experience_records WHERE id=?").run(id);
      this.invalidate(id, true);
    }
  }
}

export function identifyFile(
  name: string,
  bytes: Buffer,
): Pick<ExperienceFile, "kind" | "mime"> {
  if (!bytes.length || bytes.length > EXPERIENCE_LIMITS.fileBytes)
    throw new Error(`${name}：文件需在 20MB 以内且不能为空`);
  const ext = extname(name).toLowerCase();
  const prefix = bytes.subarray(0, 16);
  const hex = prefix.toString("hex");
  const str = prefix.toString("latin1");
  if (ext === ".pdf" && str.startsWith("%PDF-"))
    return { kind: "pdf", mime: "application/pdf" };
  if ([".jpg", ".jpeg"].includes(ext) && hex.startsWith("ffd8ff"))
    return { kind: "image", mime: "image/jpeg" };
  if (ext === ".png" && hex.startsWith("89504e470d0a1a0a"))
    return { kind: "image", mime: "image/png" };
  if (
    [".heic", ".heif"].includes(ext) &&
    str.includes("ftyp") &&
    /hei[cf]|mif1|msf1/.test(str)
  )
    return { kind: "image", mime: "image/heic" };
  if (ext === ".webp" && str.startsWith("RIFF") && str.includes("WEBP"))
    return { kind: "image", mime: "image/webp" };
  if (ext === ".docx" && hex.startsWith("504b0304"))
    return {
      kind: "document",
      mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };
  if ([".txt", ".md"].includes(ext) && !bytes.includes(0))
    return { kind: "document", mime: "text/plain" };
  if (ext === ".wav" && str.startsWith("RIFF") && str.includes("WAVE"))
    return { kind: "audio", mime: "audio/wav" };
  if (
    ext === ".mp3" &&
    (str.startsWith("ID3") ||
      (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0))
  )
    return { kind: "audio", mime: "audio/mpeg" };
  if ([".m4a", ".mp4"].includes(ext) && str.includes("ftyp"))
    return { kind: "audio", mime: "audio/mp4" };
  if (ext === ".webm" && hex.startsWith("1a45dfa3"))
    return { kind: "audio", mime: "audio/webm" };
  throw new Error(
    `${name}：格式与文件内容不符，或暂不支持。支持 PDF、DOCX、TXT、MD、HEIC、PNG、JPG、WEBP、MP3、M4A、WAV、WEBM`,
  );
}
