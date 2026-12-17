import { AnimatePresence, motion } from 'framer-motion';
import { RefreshCw, X } from 'lucide-react';
import { useTreeStore } from '../../store/treeStore';
import type { GuidebookBranchTip } from '../../lib/types';
import { GuidebookPaper } from './GuidebookPaper';

/**
 * 指导书回看：种子胶囊旁卷轴图标打开，普通弹层（仪式只属于新生时刻）。
 * 可重新生成（关掉本层、重开全屏仪式）；种子已改名时给提示。
 */
export function GuidebookViewer() {
  const open = useTreeStore((s) => s.guideViewerOpen);
  const setOpen = useTreeStore((s) => s.setGuideViewer);
  const book = useTreeStore((s) => s.guidebook);
  const seedTitle = useTreeStore((s) => s.data.seed.title);
  const setRitual = useTreeStore((s) => s.setGuideRitual);
  const openModal = useTreeStore((s) => s.openModal);

  const regenerate = () => {
    setOpen(false);
    setRitual(true);
  };

  const adopt = (tip: GuidebookBranchTip) => {
    setOpen(false);
    openModal({
      type: 'createBranch',
      prefill: {
        name: tip.name,
        description: tip.description,
        why: tip.why,
        expectedFruit: tip.expectedFruit,
        firstLeaf: tip.firstLeaf,
      },
    });
  };

  const stale = !!book && book.seedTitle.trim() !== seedTitle.trim();

  return (
    <AnimatePresence>
      {open && book && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
            className="absolute inset-0 z-[62] bg-[#2c4a36]/25 backdrop-blur-[3px]"
            aria-hidden
          />
          <div className="pointer-events-none absolute inset-0 z-[63] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ type: 'spring', stiffness: 340, damping: 30 }}
              role="dialog"
              aria-modal="true"
              aria-label="种植指导书"
              className="guide-paper pointer-events-auto flex max-h-[88vh] w-[min(94vw,560px)] flex-col rounded-3xl"
            >
              <div className="shrink-0 border-b border-[#8a6a2c]/18 px-6 pb-3 pt-5">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-[17px] font-bold text-[#3f3214]">
                    <span aria-hidden>📜</span> 种植指导书
                  </h2>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="合上"
                    className="rounded-full p-1.5 text-[#7a6338] transition hover:bg-black/5"
                  >
                    <X size={18} />
                  </button>
                </div>
                {stale && (
                  <p className="mt-2 rounded-lg bg-[rgba(150,116,56,0.12)] px-3 py-1.5 text-[12px] leading-relaxed text-[#8a6a2c]">
                    这卷书是为「{book.seedTitle}」写的，种子已改名为「{seedTitle}」，建议重新生成。
                  </p>
                )}
              </div>

              <div className="scroll-soft min-h-0 flex-1 overflow-y-auto px-6 py-2">
                <GuidebookPaper book={book} onAdopt={adopt} />
              </div>

              <div className="shrink-0 border-t border-[#8a6a2c]/18 px-6 py-3.5">
                <button
                  type="button"
                  onClick={regenerate}
                  className="flex w-full items-center justify-center gap-2 rounded-full border border-[#8a6a2c]/40 py-2 text-[13px] font-semibold text-[#6b4f23] transition hover:bg-[rgba(150,116,56,0.1)]"
                >
                  <RefreshCw size={14} /> 重新生成
                </button>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}
