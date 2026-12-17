// Local untrusted-document parsing is isolated in a terminable worker.
import { parentPort, workerData } from "node:worker_threads";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { unzipSync } from "fflate";

const bytes = await readFile(workerData.path);
const kind = workerData.kind;
try {
  let result;
  if (kind === "image") {
    let imageBytes = bytes;
    if (workerData.mime === "image/heic") {
      const { default: decode } = await import("heic-decode");
      const decoded = await decode({ buffer: bytes });
      if (decoded.width * decoded.height > 32_000_000)
        throw new Error("图片像素过大，请先缩小到 3200 万像素以内");
      const { default: jpeg } = await import("jpeg-js");
      imageBytes = jpeg.encode(
        { data: decoded.data, width: decoded.width, height: decoded.height },
        90,
      ).data;
    }
    const image = await loadImage(imageBytes);
    if (image.width * image.height > 32_000_000)
      throw new Error("图片像素过大");
    const scale = Math.min(1, 1800 / Math.max(image.width, image.height));
    const canvas = createCanvas(
      Math.round(image.width * scale),
      Math.round(image.height * scale),
    );
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    result = { image: canvas.toBuffer("image/jpeg") };
  } else if (kind === "pdf") {
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const root = path.dirname(
      fileURLToPath(import.meta.resolve("pdfjs-dist/package.json")),
    );
    const loadingTask = getDocument({
      data: new Uint8Array(bytes),
      isEvalSupported: false,
      useSystemFonts: true,
      cMapUrl: `${root}/cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${root}/standard_fonts/`,
    });
    const doc = await loadingTask.promise;
    if (doc.numPages > 50)
      throw new Error("PDF 超过 50 页，请拆成较小文件；不会静默截断");
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) =>
          "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "",
        )
        .join("")
        .trim();
      let image;
      if (text.length < 30) {
        const viewport = page.getViewport({ scale: 1 });
        const scaled = page.getViewport({
          scale: Math.min(2, 1400 / viewport.width),
        });
        if (scaled.width * scaled.height > 6_000_000)
          throw new Error("PDF 页画面过大");
        const canvas = createCanvas(
          Math.ceil(scaled.width),
          Math.ceil(scaled.height),
        );
        await page.render({
          canvas,
          canvasContext: canvas.getContext("2d"),
          viewport: scaled,
        }).promise;
        image = canvas.toBuffer("image/jpeg");
      }
      pages.push({ page: i, text, image });
      page.cleanup();
    }
    await loadingTask.destroy();
    if (pages.reduce((n, p) => n + p.text.length, 0) > 120_000)
      throw new Error("PDF 文字超过 12 万字，请拆分文件");
    result = { pages };
  } else if (kind === "audio") {
    const { parseBuffer } = await import("music-metadata");
    const metadata = await parseBuffer(
      bytes,
      { mimeType: workerData.mime },
      { duration: true },
    );
    const duration = metadata.format.duration;
    if (!duration || !Number.isFinite(duration))
      throw new Error("无法确认音频时长，请转换为 WAV 或 MP3 再上传");
    if (duration > 600) throw new Error("音频超过 10 分钟，请拆分后上传");
    result = { duration };
  } else if (workerData.mime.includes("wordprocessingml")) {
    // Check expanded size before Mammoth, which does not sanitize arbitrary HTML.
    let expanded = 0;
    let count = 0;
    unzipSync(bytes, {
      filter: (item) => {
        expanded += item.originalSize;
        count++;
        if (expanded > 50 * 1024 * 1024 || count > 2000)
          throw new Error("DOCX 展开后过大");
        return false;
      },
    });
    const { default: mammoth } = await import("mammoth");
    const text = (
      await mammoth.extractRawText(
        { buffer: bytes },
        { externalFileAccess: false },
      )
    ).value;
    if (text.length > 120_000) throw new Error("DOCX 超过 12 万字，请拆分");
    result = { text };
  } else {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.length > 120_000) throw new Error("文本超过 12 万字，请拆分");
    result = { text };
  }
  parentPort.postMessage({ ok: true, result });
} catch (error) {
  parentPort.postMessage({
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  });
}
