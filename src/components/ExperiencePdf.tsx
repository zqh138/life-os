import { useEffect, useRef, useState } from "react";
import {
  getDocument,
  GlobalWorkerOptions,
  TextLayer,
  type PDFDocumentProxy,
  type RenderTask,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { ChevronLeft, ChevronRight, Maximize, Minus, Plus } from "lucide-react";
import { quoteSpanIndices } from "../lib/experience-quote";

GlobalWorkerOptions.workerSrc = workerUrl;
export default function ExperiencePdf({
  url,
  page,
  onPage,
  quote,
}: {
  url: string;
  page: number;
  onPage: (page: number) => void;
  quote: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(500);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const task = getDocument({ url });
    let disposed = false;
    setError("");
    setLoading(true);
    setDoc(null);
    void task.promise
      .then((value) => {
        if (!disposed) setDoc(value);
      })
      .catch(() => {
        if (!disposed) {
          setError("PDF 无法预览，可下载原文件；加密文件请先解除密码");
          setLoading(false);
        }
      });
    return () => {
      disposed = true;
      void task.destroy();
    };
  }, [url]);
  useEffect(() => {
    const observer = new ResizeObserver((entries) =>
      setWidth(Math.max(220, entries[0]!.contentRect.width - 28)),
    );
    if (frame.current) observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!doc || !canvas.current || !text.current) return;
    let disposed = false;
    let render: RenderTask | undefined;
    let layer: TextLayer | undefined;
    setLoading(true);
    const renderPage = async () => {
      const p = await doc.getPage(Math.max(1, Math.min(page, doc.numPages)));
      if (disposed) return;
      const base = p.getViewport({ scale: 1 });
      const viewport = p.getViewport({ scale: (width / base.width) * zoom });
      const c = canvas.current!;
      const t = text.current!;
      const dpr = Math.min(2, devicePixelRatio || 1);
      c.width = Math.ceil(viewport.width * dpr);
      c.height = Math.ceil(viewport.height * dpr);
      c.style.width = `${viewport.width}px`;
      c.style.height = `${viewport.height}px`;
      t.replaceChildren();
      t.style.setProperty("--scale-factor", String(viewport.scale));
      t.style.setProperty("--total-scale-factor", String(viewport.scale));
      t.style.width = `${viewport.width}px`;
      t.style.height = `${viewport.height}px`;
      render = p.render({
        canvas: c,
        canvasContext: c.getContext("2d")!,
        viewport,
        transform: [dpr, 0, 0, dpr, 0, 0],
      });
      await render.promise;
      if (disposed) return;
      layer = new TextLayer({
        textContentSource: await p.getTextContent(),
        container: t,
        viewport,
      });
      await layer.render();
      if (disposed) return;
      if (quote) {
        const all = [...t.querySelectorAll("span")];
        const spans = quoteSpanIndices(
          all.map((span) => span.textContent ?? ""),
          quote,
        ).map((index) => all[index]!);
        for (const span of spans) span.classList.add("experience-quote-hit");
        const hit = spans[0];
        const scroller = t.closest<HTMLElement>(".experience-pdf-scroll");
        if (hit && scroller) {
          const target = scroller.scrollTop + hit.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight / 2;
          scroller.scrollTo({ top: Math.max(0, target), behavior: "auto" });
        }
      }
      setLoading(false);
    };
    void renderPage().catch((e) => {
      if (!disposed && e?.name !== "RenderingCancelledException") {
        setError("此页无法预览，请下载原文件核对");
        setLoading(false);
      }
    });
    return () => {
      disposed = true;
      render?.cancel();
      layer?.cancel();
    };
  }, [doc, page, width, zoom, quote]);
  return (
    <div className="experience-pdf">
      <div className="experience-preview-toolbar">
        <button
          className="experience-icon"
          aria-label="上一页"
          disabled={!doc || page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft size={16} />
        </button>
        <span>
          第 {page} 页 / 共 {doc?.numPages ?? "—"} 页
        </span>
        <button
          className="experience-icon"
          aria-label="下一页"
          disabled={!doc || page >= doc.numPages}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRight size={16} />
        </button>
        <div className="experience-preview-spacer" />
        <button
          className="experience-icon"
          aria-label="缩小预览"
          disabled={zoom <= 0.6}
          onClick={() => setZoom((z) => Math.max(0.6, z - 0.2))}
        >
          <Minus size={16} />
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button
          className="experience-icon"
          aria-label="放大预览"
          disabled={zoom >= 2}
          onClick={() => setZoom((z) => Math.min(2, z + 0.2))}
        >
          <Plus size={16} />
        </button>
        <button
          className="experience-icon"
          aria-label="全屏预览"
          onClick={() => {
            void frame.current
              ?.requestFullscreen()
              .catch(() => setError("浏览器不允许全屏，可使用放大按钮"));
          }}
        >
          <Maximize size={16} />
        </button>
      </div>
      <div className="experience-pdf-scroll" ref={frame}>
        {loading && (
          <div className="experience-loading" role="status">
            正在读取 PDF 原页…
          </div>
        )}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <div className="experience-pdf-page">
          <canvas ref={canvas} aria-label={`PDF 第 ${page} 页`} />
          <div ref={text} className="textLayer" />
        </div>
      </div>
    </div>
  );
}
