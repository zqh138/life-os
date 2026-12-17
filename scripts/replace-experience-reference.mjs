// One-record, opt-in replacement with downloaded public learning resources.
// Preserve the previous record and bytes; never edit other records or credentials.
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { parseFile } from "music-metadata";
import { ExperienceStore, hashBytes } from "../server/experience-store.ts";
import { ExperienceBackups } from "../server/experience-backup.ts";
import { parseLocal, validateReport } from "../server/experience-ai.ts";

const id = "7a167032-cb45-4e35-8fb6-bf2a84c90210";
const root = resolve("output/experience-reference-2026-10-10");
const api = "http://127.0.0.1:8787/api/experiences";
const temp = mkdtempSync(join(tmpdir(), "life-os-reference-"));
const db = new DatabaseSync(join(temp, "reference.db"));
const deadline = setTimeout(() => { console.error("资料替换超过两分钟，已停止"); process.exit(1); }, 120_000);
async function get(url, bytes = false) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return bytes ? Buffer.from(await response.arrayBuffer()) : response.json();
}
try {
  const original = await get(`${api}/detail?id=${id}`);
  if (original.demo !== true || original.version !== 2 || original.files.length !== 4)
    throw new Error("记录已修改，停止替换以保留最新编辑");
  db.exec("CREATE TABLE projects(id INTEGER PRIMARY KEY,title TEXT)");
  const store = new ExperienceStore(db, join(temp, "files"));
  store.save(original);
  for (const file of original.files) {
    const bytes = await get(`${api}/file?record=${id}&file=${file.id}`, true);
    if (hashBytes(bytes) !== file.hash) throw new Error("旧素材校验失败");
    store.put(bytes, file.id);
    if (file.preview) store.put(await get(`${api}/file?record=${id}&file=${file.id}&preview=1`, true), file.preview);
  }
  const backup = new ExperienceBackups(store).export();
  writeFileSync(join(root, "previous-record.zip"), backup, { mode: 0o600 });
  const info = JSON.parse(readFileSync(join(root, "source.json"), "utf8"));
  if (!info.transcript?.startsWith("Teacher:") || !info.url.startsWith("https://learnenglish.britishcouncil.org/"))
    throw new Error("官方逐字稿来源无效");
  const transcript = `# A student discussion — 官方逐字稿\n\n来源：British Council LearnEnglish\n${info.url}\n\n版权归 British Council，供本地个人学习参考。以下是官网提供的录音文本，不是用户的发言，也不是自动语音识别结果。\n\n${info.transcript}\n`;
  writeFileSync(join(root, "BritishCouncil-官方逐字稿.md"), transcript);
  const duration = (await parseFile(join(root, "BritishCouncil-Student-discussion.mp3"))).format.duration;
  if (!duration || duration < 180 || duration > 190) throw new Error("官方录音时长校验失败");
  const now = Date.now();
  let record = {
    ...original,
    title: "英语听力精读：学生讨论",
    note: "British Council B1 听力 · 比较与转折表达 · 官方练习、原始录音与逐字稿",
    demo: undefined, files: [], sources: [], reports: [], error: undefined,
    status: "saved", progress: "", updatedAt: now,
  };
  store.save(record);
  const names = ["BritishCouncil-Student-discussion.pdf", "BritishCouncil-Student-discussion.mp3", "BritishCouncil-官方逐字稿.md"];
  record = store.attach(id, record.version, names.map(name => ({name, bytes: readFileSync(join(root, name)), personal: false})));
  const add = (file, text, extra = {}) => record.sources.push({
    id: randomUUID(), recordId: id, fileId: file.id, label: file.name,
    text, originalText: text, method: "text", revision: 1,
    confirmed: false, personal: false, ...extra,
  });
  for (const file of record.files) {
    file.status = "ready";
    if (file.kind === "pdf") {
      const parsed = await parseLocal(file, store.path(file.id), AbortSignal.timeout(15_000));
      file.pages = parsed.pages.length;
      if (file.pages !== 4) throw new Error("官方练习应为四页");
      parsed.pages.forEach(p => add(file, p.text, {method: "pdf", page: p.page, label: `${file.name} · 第 ${p.page} 页`}));
    } else if (file.kind === "audio") {
      // The official transcript covers the full track. No invented sentence timestamps.
      add(file, info.transcript, {start: 0, end: duration, method: "text", label: "官方录音逐字稿 · 全篇 3:04"});
    } else add(file, transcript);
  }
  const p1 = record.sources.find(s => s.page === 1);
  const p3 = record.sources.find(s => s.page === 3);
  const voice = record.sources.find(s => s.start === 0);
  const quote = "while Earth is about 150 million.";
  const raw = {
    summary: "这份听力练习适合训练比较关系、转折表达与数字记录；建议先听录音，再对照逐字稿。",
    findings: [
      {title: "抓住 while：把两个数字放进同一张比较表", detail: "距离比较句用 while 连接两颗行星。听的时候分别记录对象、数字和单位，不把后一个数字当作对前一句的补充。", aboutUser: false,
        citations: [{sourceId: p3.id, quote}, {sourceId: voice.id, quote}]},
      {title: "先练比较表达，再做信息归类", detail: "练习首页要求把表达分成“相同”和“不同”两组，然后将听到的特征归到对应行星。先完成这一步，比直接翻到答案页更便于核对听懂了哪类信息。", aboutUser: false,
        citations: [{sourceId: p1.id, quote: "Write the words and phrases in the correct group."}]},
    ],
    questions: ["首听时，你容易漏掉数字、转折词，还是对象之间的对应关系？做完练习再填写实际错题。"],
    nextSteps: ["3分钟：先做 PDF 第1页的比较表达分类。", "4分钟：完整听一遍官方录音，不先看答案，记录两颗行星的差异。", "8分钟：对照第3页逐字稿复听，再用第4页答案核对；记录真实错题后更新分析。"],
    materials: ["British Council 官方4页练习PDF", "官方原始MP3录音，184秒", "官网配套逐字稿"],
    warnings: ["这些文件是参考学习资料，其中人物不是用户；尚未记录用户答题结果，不推断你的成绩或能力。", "资料精读由助手根据官方原文整理，未调用网站配置的分析接口。逐字稿覆盖全篇，未标注未经核实的句子秒数。", "版权归 British Council；本地学习使用，公开参赛材料需另行核对转载许可。"],
  };
  record.reports = [{...validateReport(raw, record.sources), id: randomUUID(), createdAt: now,
    sourceVersion: record.version, scope: "current", scopeIds: [id],
    sourceRefs: record.sources.map(s => ({id: s.id, revision: s.revision})),
    external: [{title: "British Council · A student discussion", url: info.url, excerpt: "B1 听力课程，含原始录音、练习与逐字稿。", mode: "page", fetchedAt: now},
      {title: "British Council · 使用条款", url: "https://www.britishcouncil.org/terms", excerpt: "素材版权与转载范围须遵守原网站条款。", mode: "page", fetchedAt: now}],
  }];
  record.status = "complete";
  record.progress = "官方资料已导入，原文与引用已校验";
  store.save(record);
  const zip = new ExperienceBackups(store).export();
  new ExperienceBackups(store).preview(zip);
  writeFileSync(join(root, "learning-materials.zip"), zip);
  if (process.argv.includes("--install")) {
    const live = new DatabaseSync(resolve("data/life-os.db"));
    try {
      live.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
      const row = live.prepare("SELECT payload FROM experience_records WHERE id=?").get(id);
      if (row?.payload !== JSON.stringify(original)) throw new Error("记录已变化，保留最新编辑");
      for (const file of record.files) copyFileSync(store.path(file.id), resolve("data/experience-files", file.id));
      const result = live.prepare("UPDATE experience_records SET version=?,updated_at=?,payload=? WHERE id=? AND version=?")
        .run(record.version, record.updatedAt, JSON.stringify(record), id, original.version);
      if (result.changes !== 1) throw new Error("记录版本校验失败");
      live.exec("COMMIT");
    } catch (error) { live.exec("ROLLBACK"); throw error; }
    finally { live.close(); }
  }
  console.log(JSON.stringify({id, title: record.title, version: record.version, installed: process.argv.includes("--install"), files: names, pages: 4, audioSeconds: duration, citations: record.reports[0].findings.flatMap(f=>f.citations).length, referenceOnly: record.sources.every(s=>!s.personal), url: `http://localhost:5173/#experience/${id}`}));
} finally {clearTimeout(deadline); db.close(); rmSync(temp, {recursive: true, force: true});}
