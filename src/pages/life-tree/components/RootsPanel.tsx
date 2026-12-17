
import { useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Network, X } from 'lucide-react';
import { useTreeStore } from '../store/treeStore';
import { useServerState } from '../../../api';

export function RootsPanel() {
  const state = useServerState();
  const open = useTreeStore((s) => s.rootsOpen);
  const setOpen = useTreeStore((s) => s.setRootsOpen);
  const roots = useTreeStore((s) => s.data.roots);
  const selectedRoot = useTreeStore((s) => s.selectedRootId);
  const setRootStrength = useTreeStore((s) => s.setRootStrength);

  const avg = useMemo(
    () => Math.round(roots.reduce((n, r) => n + r.strength, 0) / Math.max(roots.length, 1)),
    [roots],
  );

  useEffect(() => {
    if (!open || !selectedRoot) return;
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(`living-${selectedRoot}`);
      element?.scrollIntoView({ block: 'nearest' });
      element?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, selectedRoot]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
            className="absolute inset-0 z-[55] bg-[#2c4a36]/30 backdrop-blur-[3px]"
            aria-hidden
          />
          {/* 居中由 flex 容器负责（framer 的 transform 会覆盖 translate 类） */}
          <div className="absolute inset-0 z-[56] flex items-end justify-center sm:items-center sm:p-4">
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 300, damping: 32 }}
            role="dialog"
            aria-label="我的根系"
            className="glass-deep scroll-soft flex max-h-[82vh] w-full flex-col rounded-t-3xl
                       sm:h-[620px] sm:max-h-[86vh] sm:w-[min(680px,92vw)] sm:rounded-3xl"
          >
            <div className="shrink-0 border-b border-black/5 p-5 pb-4">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="flex items-center gap-2 text-[18px] font-bold text-tree-ink">
                    <Network size={19} className="text-[#8C6540]" /> 我的根系
                  </h2>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-tree-sub">
                    根来自你的原则库：一类原则长成一条根，扎实度按原则数量和被调用次数生长。滑块是你给自己的手动校准。
                  </p>
                </div>
                <button
                  onClick={() => setOpen(false)}
                  aria-label="关闭根系"
                  className="rounded-full p-1.5 text-tree-sub transition hover:bg-black/5"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="mt-3 flex items-center gap-2.5 rounded-xl bg-[#8C6540]/[0.08] px-3.5 py-2.5">
                <span className="text-[12.5px] font-medium text-[#6B4A2E]">整体扎实度</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/10">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-[#A98058] to-[#6B4A2E]"
                    animate={{ width: `${avg}%` }}
                    transition={{ type: 'spring', stiffness: 120, damping: 22 }}
                  />
                </div>
                <span className="w-9 text-right text-[13px] font-bold tabular-nums text-[#6B4A2E]">{avg}</span>
              </div>
            </div>

            <ul className="scroll-soft flex-1 space-y-2 overflow-y-auto p-4">
              {roots.map((root) => (
                <li
                  key={root.id}
                  id={`living-${root.id}`}
                  data-selected={selectedRoot === root.id}
                  className="flex items-center gap-4 rounded-2xl border border-black/5 bg-white/72 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-[14.5px] font-bold text-tree-ink">{root.name}</p>
                      <span className="rounded-full bg-[#8C6540]/10 px-2 py-0.5 text-[10.5px] font-medium text-[#8C6540]">
                        {root.type}
                      </span>
                    </div>
                    {root.description && (
                      <p className="mt-0.5 truncate text-[12.5px] text-tree-sub">{root.description}</p>
                    )}
                    <details className="n-principles">
                      <summary>查看支撑这条根的原则</summary>
                      {state?.principles.filter((p) => p.category === root.name && p.lifecycleStatus !== 'archived').map((p) => <article key={p.id}><strong>{p.title}</strong>{p.triggerText && <p>触发：{p.triggerText}</p>}{p.actionText && <p>做法：{p.actionText}</p>}{p.evidenceText && <p>证据：{p.evidenceText}</p>}</article>)}
                      <button className="garden-button subtle" onClick={() => { setOpen(false); window.dispatchEvent(new CustomEvent('life-os-nav', { detail: { page: 'principles' } })); }}>到原则库编辑</button>
                    </details>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={root.strength}
                    onChange={(e) => setRootStrength(root.id, Number(e.target.value))}
                    aria-label={`${root.name} 的扎实度`}
                    className="h-1.5 w-28 shrink-0 cursor-pointer appearance-none rounded-full bg-black/10 accent-[#8C6540] sm:w-36"
                  />
                  <span className="w-8 shrink-0 text-right text-[13.5px] font-bold tabular-nums text-[#6B4A2E]">
                    {root.strength}
                  </span>
                </li>
              ))}
            </ul>
          </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}
