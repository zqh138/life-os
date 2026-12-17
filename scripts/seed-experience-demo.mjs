// Explicit opt-in, additive import through the existing merge/CAS API.
// No real model, API key, user transcript or production DB access.
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseFile } from "music-metadata";
import { ExperienceStore } from "../server/experience-store.ts";
import { parseLocal, validateReport } from "../server/experience-ai.ts";
import { ExperienceBackups } from "../server/experience-backup.ts";

const demoId = "7a167032-cb45-4e35-8fb6-bf2a84c90210";
const root = resolve("output/experience-demo-2026-10-10");
const api = "http://127.0.0.1:8787/api/experiences";
const temp = mkdtempSync(join(tmpdir(), "life-os-demo-build-"));
const db = new DatabaseSync(join(temp, "demo.db"));
const deadline = setTimeout(() => {
  console.error("演示构建超过两分钟，已退出");
  process.exit(1);
}, 120_000);
const scripts = [
  "这是人生系统的演示复盘。下面的训练数据和声音都是合成的，不代表真实用户的学习经历。",
  "样例中，整句首听时后半句正确率为百分之三十八。按意群分段复听后，正确率提高到百分之七十五。回想前半句时，容易错过下一条信息。",
  "但是，同一句子重复练习会带来熟悉度。下一次应该换五句陌生长句，记录首听和复听的差异，再确认分段策略有没有帮助。",
];
async function request(operation, body, binary = false) {
  const response = await fetch(api + operation, {
    method: "POST",
    headers: {
      "Content-Type": binary ? "application/zip" : "application/json",
    },
    body: binary ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
  return data;
}
try {
  mkdirSync(root, { recursive: true });
  db.exec("CREATE TABLE projects(id INTEGER PRIMARY KEY,title TEXT)");
  const store = new ExperienceStore(db, join(temp, "files"));
  const timings = [];
  let elapsed = 0;
  for (let i = 0; i < scripts.length; i++) {
    const path = join(temp, `voice-${i}.aiff`);
    execFileSync(
      "/usr/bin/say",
      ["-v", "Tingting", "-r", "185", "-o", path, scripts[i]],
      { timeout: 25_000, stdio: "ignore" },
    );
    const { format } = await parseFile(path);
    if (!format.duration) throw new Error("合成音频没有有效时长");
    timings.push({
      start: elapsed,
      end: elapsed + format.duration,
      text: scripts[i],
    });
    elapsed += format.duration;
  }
  const audio = join(root, "演示复盘-合成语音.wav");
  execFileSync(
    "ffmpeg",
    [
      "-nostdin",
      "-hide_banner",
      "-loglevel",
      "error",
      ...timings.flatMap((_, i) => ["-i", join(temp, `voice-${i}.aiff`)]),
      "-filter_complex",
      "[0:a][1:a][2:a]concat=n=3:v=0:a=1[out]",
      "-map",
      "[out]",
      "-c:a",
      "pcm_s16le",
      "-ar",
      "22050",
      "-t",
      "120",
      "-y",
      audio,
    ],
    { timeout: 25_000, stdio: "ignore" },
  );
  const duration = (await parseFile(audio)).format.duration;
  if (!duration || Math.abs(duration - elapsed) > 0.2)
    throw new Error("音频时间轴校验失败");
  const log =
    "# 演示复盘：把漏听变成可训练的线索\n\n> 合成样例，不是你的真实数据，不是官方真题。\n\n## 训练记录\n72 分钟，16 句长句。整句首听后半句正确率 38%，分段复听后 75%。\n\n## 不确定的解释\n我原以为是单词不认识；复听却能理解大部分单词。可能是信息分段，也可能只是熟悉了同一句话。\n\n## 下次验证\n换 5 句陌生长句，记录首听、分段复听与再换句的结果。\n\n## 体验方式\n点击 PDF 第 1 页引用看图表与高亮；点击第 2 页引用看原创句子拆解；点击录音引用跳到合成旁白的对应位置；切换图片看高清场景；可以纠正文字并导出 Markdown。更新分析需要另行确认发送给你配置的服务商。\n";
  writeFileSync(join(root, "演示复盘笔记.md"), log);
  const initial = store.create({
    title: "【演示样例】四级听力：把漏听变成线索",
    day: "2026-10-10",
    note: "合成样例 · 72分钟 / 16句长句 / 素材→证据→下一步；不是你的学习记录。",
  });
  db.prepare("DELETE FROM experience_records WHERE id=?").run(initial.id);
  let record = { ...initial, id: demoId, demo: true, sources: [] };
  store.save(record);
  const names = [
    "听力训练复盘.pdf",
    "学习场景-生成图.png",
    "演示复盘-合成语音.wav",
    "演示复盘笔记.md",
  ];
  record = store.attach(
    record.id,
    record.version,
    names.map((name) => ({
      name,
      bytes: readFileSync(join(root, name)),
      personal: false,
    })),
  );
  const add = (file, text, extra = {}) =>
    record.sources.push({
      id: randomUUID(),
      recordId: record.id,
      fileId: file?.id,
      label: file?.name ?? "演示说明",
      text,
      originalText: text,
      method: "user",
      revision: 1,
      confirmed: true,
      personal: false,
      ...extra,
    });
  for (const file of record.files) {
    file.status = "ready";
    if (file.kind === "pdf") {
      const result = await parseLocal(
        file,
        store.path(file.id),
        AbortSignal.timeout(15_000),
      );
      file.pages = result.pages.length;
      for (const page of result.pages)
        add(file, page.text, {
          method: "pdf",
          page: page.page,
          label: `${file.name} · 第 ${page.page} 页`,
        });
    } else if (file.kind === "audio") {
      timings.forEach((segment, i) =>
        add(file, segment.text, {
          ...segment,
          label: `合成旁白脚本 · 片段 ${i + 1} · ${segment.start.toFixed(1)}-${segment.end.toFixed(1)} 秒`,
        }),
      );
    } else if (file.kind === "image") {
      add(
        file,
        "AI 生成的学习场景图：英文练习纸、紫色笔记本、银色耳机与自然光。图中信息不是训练成绩或用户事实；这是人工描述，不是 OCR 识别。",
        { label: "学习场景 · 生成图的人工描述" },
      );
    } else add(file, log, { method: "text" });
  }
  add(undefined, record.note);
  const p1 = record.sources.find((s) => s.page === 1),
    p2 = record.sources.find((s) => s.page === 2),
    voice = record.sources.find((s) => s.start === timings[1].start);
  const quote1 = "分段复听后，后半句正确率从 38% 提升到 75%。";
  const quote2 = "she changed her plan after checking the timetable.";
  const raw = {
    summary: "示范分析：复听改善值得记录，但单次同句重复不能证明稳定能力改变。",
    findings: [
      {
        title: "先训练“信息分段”，不只是再听一遍",
        detail:
          "样例的后半句正确率提升了37个百分点，旁白也提到追赶前半句会漏掉下一条信息。可先验证意群分段是否有帮助；这不是对你的能力判断。",
        aboutUser: false,
        citations: [
          { sourceId: p1.id, quote: quote1 },
          { sourceId: voice.id, quote: "回想前半句时，容易错过下一条信息。" },
        ],
      },
      {
        title: "抓主句动作，别被开头的情绪线索带走",
        detail:
          "原创练习句中，confident 只是让步背景，真正发生的动作是 changed her plan。点引文可看第2页三段拆解。",
        aboutUser: false,
        citations: [{ sourceId: p2.id, quote: quote2 }],
      },
    ],
    questions: [
      "提升来自分段策略，还是重复同一句子的熟悉度？换5句未练过的长句再核实。",
    ],
    nextSteps: [
      "5分钟：选5句陌生长句，记录首听后半句信息。",
      "10分钟：按意群停顿复听，标记转折词和主句动作。",
      "5分钟：换另一组句子复测，保存差异而不是只记感受。",
    ],
    materials: [
      "3页可检索复盘PDF",
      "AI生成学习场景图，人工说明",
      "中文合成语音，脚本与实际片段时长",
      "Markdown复盘笔记",
    ],
    warnings: [
      "演示分析由助手编写，未调用真实分析模型；数字、经历和语音均为合成。",
      "样例已隔离，不参与其他经历的AI历史参考，也没有写入行动池、原则库或人格数据。",
    ],
  };
  const report = validateReport(raw, record.sources);
  record.reports = [
    {
      ...report,
      id: randomUUID(),
      createdAt: Date.now(),
      sourceVersion: record.version,
      scope: "current",
      scopeIds: [record.id],
      sourceRefs: record.sources.map((s) => ({
        id: s.id,
        revision: s.revision,
      })),
      external: [],
    },
  ];
  record.status = "saved";
  record.progress = "演示资料已准备；没有调用真实分析接口";
  store.save(record);
  const zip = new ExperienceBackups(store).export();
  writeFileSync(join(root, "经历演示样例.zip"), zip);
  // Verify the exported package through the same strict importer before installing.
  const preview = new ExperienceBackups(store).preview(zip);
  if (preview.conflicts !== 1) throw new Error("样例备份校验失败");
  const result = {
    demoId,
    url: `http://localhost:5173/#experience/${demoId}`,
    files: names,
    pages: 3,
    audioSeconds: duration,
    quotesVerified: true,
    modelCalls: 0,
  };
  if (process.argv.includes("--install")) {
    const view = await request("/import-preview", zip, true);
    if (view.added === 1)
      result.import = await request("/import", {
        token: view.token,
        confirmed: true,
      });
    else {
      await request("/import-cancel", { token: view.token });
      result.import = {
        added: 0,
        conflicts: view.conflicts,
        deleted: view.deleted,
      };
      console.log("已有样例或本机已删除；保留现有内容，不覆盖、不复活。");
    }
  }
  writeFileSync(
    join(root, "demo-manifest.json"),
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result, null, 2));
} finally {
  clearTimeout(deadline);
  db.close();
  rmSync(temp, { recursive: true, force: true });
}
