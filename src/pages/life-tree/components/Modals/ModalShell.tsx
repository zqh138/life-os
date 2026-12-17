
import { useEffect, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useTreeStore } from '../../store/treeStore';

export function ModalShell({
  open,
  title,
  emoji,
  children,
}: {
  open: boolean;
  title: string;
  emoji: string;
  children: ReactNode;
}) {
  const closeModal = useTreeStore((s) => s.closeModal);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, closeModal]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeModal}
            className="absolute inset-0 z-[60] bg-[#2c4a36]/25 backdrop-blur-[3px]"
            aria-hidden
          />
          <div className="pointer-events-none absolute inset-0 z-[61] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ type: 'spring', stiffness: 360, damping: 30 }}
              role="dialog"
              aria-modal="true"
              aria-label={title}
              className="glass-deep pointer-events-auto w-full max-w-[440px] rounded-3xl p-6"
            >
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[18px] font-bold text-tree-ink">
                  <span aria-hidden>{emoji}</span> {title}
                </h2>
                <button
                  onClick={closeModal}
                  aria-label="关闭"
                  className="rounded-full p-1.5 text-tree-sub transition hover:bg-black/5"
                >
                  <X size={18} />
                </button>
              </div>
              {children}
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="mt-4 block">
      <span className="text-[12.5px] font-semibold text-tree-deep">{label}</span>
      {hint && <span className="ml-2 text-[11.5px] font-normal text-tree-sub">{hint}</span>}
      <div className="mt-1.5">{children}</div>
    </label>
  );
}

/** 树页统一文本控件材质，定义在 tree.css 的 .field-input（玻璃底 + 绿色聚焦柔光） */
export const inputCls = 'field-input';
