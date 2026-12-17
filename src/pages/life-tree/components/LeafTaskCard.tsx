
import { motion } from 'framer-motion';
import { Check, X } from 'lucide-react';

interface Props {
  leafTitle: string;
  leafDescription: string;
  branchName: string;
  onComplete: () => void;
  onClose: () => void;
}

/** 点击叶子后浮现的行动小卡（在 SVG foreignObject 内渲染，随树缩放/拖动） */
export function LeafTaskCard({ leafTitle, leafDescription, branchName, onComplete, onClose }: Props) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 6, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
      className="glass-deep flex h-full flex-col rounded-2xl p-3.5"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="rounded-full bg-tree-green/10 px-2.5 py-0.5 text-[11px] font-medium text-tree-green">
          {branchName}
        </span>
        <button
          onClick={onClose}
          aria-label="关闭"
          className="rounded-full p-1 text-tree-sub transition hover:bg-black/5"
        >
          <X size={14} />
        </button>
      </div>

      <p className="mt-2 line-clamp-2 text-[14px] font-semibold leading-snug text-tree-ink">{leafTitle}</p>
      {leafDescription && (
        <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-tree-sub">{leafDescription}</p>
      )}

      <button
        onClick={onComplete}
        className="mt-auto flex items-center justify-center gap-1.5 rounded-xl bg-tree-btn px-3 py-2 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(63,145,66,0.28)] transition hover:brightness-105 active:scale-[0.98]"
      >
        <Check size={15} strokeWidth={3} />
        完成，让它开花
      </button>
    </motion.div>
  );
}
