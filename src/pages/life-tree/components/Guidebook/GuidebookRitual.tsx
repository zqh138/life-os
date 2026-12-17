import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookMarked, X } from 'lucide-react';
import { useServerState } from '../../../../api';
import { useTreeStore } from '../../store/treeStore';
import { generateGuidebook } from '../../services/guideService';
import type { Guidebook, GuidebookBranchTip } from '../../lib/types';
import { GuidebookPaper } from './GuidebookPaper';

const HINTS = ['接住你的愿望…', '翻读原则与土壤…', '等待种子吸水…'];

/**
 * 播种仪式：种下/改种种子后自动全屏。
 * loading 可跳过（不发装订）；ready 后新书仅预览，「装订保存」才覆盖旧书。
 */
export function GuidebookRitual() {
  const open = useTreeStore((s) => s.guideRitualOpen);
  const setOpen = useTreeStore((s) => s.setGuideRitual);
  const seed = useTreeStore((s) => s.data.seed);
  const branches = useTreeStore((s) => s.data.branches);
  const hasOldBook = useTreeStore((s) => s.guidebook !== null);
  const bindGuidebook = useTreeStore((s) => s.bindGuidebook);
  const openModal = useTreeStore((s) => s.openModal);
  const serverState = useServerState();

  const [phase, setPhase] = useState<'loading' | 'ready'>('loading');
  const [book, setBook] = useState<Guidebook | null>(null);
  const [hintIdx, setHintIdx] = useState(0);

  // 每次打开都重新生成；cancelled 保证跳过/连改时旧请求不回写
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setPhase('loading');
    setBook(null);
    setHintIdx(0);

    const hintTimer = setInterval(() => setHintIdx((i) => (i + 1) % HINTS.length), 1700);
    void generateGuidebook({
      seed: { title: seed.title, description: seed.description },
      principles: serverState?.principles ?? [],
      branches,
    }).then((res) => {
      if (cancelled) return;
      setBook(res);
      setPhase('ready');
    });

    return () => {
      cancelled = true;
      clearInterval(hintTimer);
    };
    // 只在「开」的边缘触发；seed/branches 取打开瞬间的值
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  const bindAndClose = (b: Guidebook) => {
    bindGuidebook(b);
    setOpen(false);
  };

  const adopt = (tip: GuidebookBranchTip) => {
    if (!book) return;
    // 采纳说明书的建议 = 认可全书：先装订，再带着预填打开建枝弹窗
    bindGuidebook(book);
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

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35 }}
          className="ritual-veil absolute inset-0 z-[70] flex flex-col items-center justify-center p-3 sm:p-8"
          role="dialog"
          aria-modal="true"
          aria-label="播种仪式：树苗种植指导书"
        >
          {phase === 'loading' ? (
            <div className="flex flex-col items-center text-center">
              <div className="ritual-seed" aria-hidden>
                <i />
                <i />
                <span>🌱</span>
              </div>
              <motion.p
                key={hintIdx}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-7 text-[14px] tracking-[0.2em] text-[#cfe6cf]"
              >
                {HINTS[hintIdx]}
              </motion.p>
              <p className="mt-2 text-[11.5px] tracking-widest text-[#8fb094]">为「{seed.title}」撰写中</p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="absolute right-5 top-5 flex items-center gap-1.5 rounded-full border border-white/20 px-3.5 py-1.5 text-[12.5px] text-white/85 transition hover:bg-white/10"
              >
                <X size={14} /> 跳过
              </button>
            </div>
          ) : (
            book && (
              <motion.div
                initial={{ opacity: 0, scaleY: 0.12 }}
                animate={{ opacity: 1, scaleY: 1 }}
                exit={{ opacity: 0, scaleY: 0.4 }}
                transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                style={{ transformOrigin: '50% 50%' }}
                className="flex max-h-[92%] w-[min(94vw,680px)] flex-col"
              >
                <div className="guide-rod shrink-0" aria-hidden />
                <div className="guide-paper -mt-[2px] flex min-h-0 flex-1 flex-col rounded-b-[8px]">
                  <div className="scroll-soft min-h-0 flex-1 overflow-y-auto px-5 pb-7 pt-5 sm:px-9">
                    <GuidebookPaper book={book} onAdopt={adopt} />
                  </div>
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 1.7 }}
                    className="shrink-0 border-t border-[#8a6a2c]/20 bg-[rgba(255,252,240,0.7)] px-5 py-4 sm:px-9"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setOpen(false)}
                        className="text-[12.5px] font-medium text-[#8a7142] transition hover:text-[#5e4a24]"
                      >
                        {hasOldBook ? '丢弃，保留旧书' : '先不装订'}
                      </button>
                      <button
                        type="button"
                        onClick={() => bindAndClose(book)}
                        className="flex items-center gap-2 rounded-full bg-gradient-to-r from-[#6b4a22] to-[#4a3214] px-6 py-2.5 text-[13.5px] font-bold text-[#fbf2dc] shadow-[0_8px_22px_rgba(74,50,20,0.4)] transition hover:brightness-110 active:scale-[0.98]"
                      >
                        <BookMarked size={15} /> 装订保存
                      </button>
                    </div>
                  </motion.div>
                </div>
                <div className="guide-rod shrink-0" aria-hidden />
              </motion.div>
            )
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
