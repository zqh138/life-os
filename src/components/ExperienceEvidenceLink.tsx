import { useEffect, useState, type RefObject } from "react";

type Points = { key: string; x1: number; y1: number; x2: number; y2: number };

/** Connect only a visible, matched original quote to its own evidence. */
export default function ExperienceEvidenceLink({
  workspace,
  sourceId,
  quote,
}: {
  workspace: RefObject<HTMLDivElement | null>;
  sourceId: string;
  quote: string;
}) {
  const [points, setPoints] = useState<Points | null>(null);
  const key = `${sourceId}\n${quote}`;
  useEffect(() => {
    const root = workspace.current;
    if (!root) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const clip = root
        .querySelector(".experience-pdf-scroll")
        ?.getBoundingClientRect();
      const hits = [...root.querySelectorAll(".experience-quote-hit")];
      const hit = hits.at(-1)?.getBoundingClientRect();
      const evidence = [
        ...root.querySelectorAll<HTMLElement>(".experience-evidence-item"),
      ].find(
        (item) =>
          item.dataset.sourceId === sourceId && item.dataset.quote === quote,
      );
      const target = evidence
        ?.querySelector(".experience-quote")
        ?.getBoundingClientRect();
      const box = root.getBoundingClientRect();
      let next: Points | null = null;
      if (
        window.innerWidth > 900 &&
        sourceId &&
        quote &&
        clip &&
        hit &&
        target
      ) {
        const y1 = hit.top + hit.height / 2;
        const y2 = target.top + target.height / 2;
        if (
          hit.width > 0 &&
          target.width > 0 &&
          hit.right <= clip.right &&
          hit.left >= clip.left &&
          y1 >= clip.top &&
          y1 <= clip.bottom &&
          y1 >= 0 &&
          y1 <= innerHeight &&
          y2 >= 0 &&
          y2 <= innerHeight
        ) {
          next = {
            key,
            x1: hit.right - box.left + 4,
            y1: y1 - box.top,
            x2: target.left - box.left - 5,
            y2: y2 - box.top,
          };
        }
      }
      setPoints((previous) =>
        JSON.stringify(previous) === JSON.stringify(next) ? previous : next,
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(root);
    const mutation = new MutationObserver(schedule);
    mutation.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
    document.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
      document.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, [workspace, sourceId, quote, key]);
  if (!points || points.key !== key || !sourceId || !quote) return null;
  const { x1, y1, x2, y2 } = points;
  const bend = (x1 + x2) / 2;
  return (
    <svg
      className="experience-evidence-link"
      role="img"
      aria-label="选中原句与对应证据的定位连线"
    >
      <path d={`M ${x1} ${y1} C ${bend} ${y1}, ${bend} ${y2}, ${x2} ${y2}`} />
      <circle cx={x1} cy={y1} r="2.5" />
      <circle cx={x2} cy={y2} r="2.5" />
    </svg>
  );
}
