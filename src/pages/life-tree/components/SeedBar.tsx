
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { Check, Pencil, ScrollText, Sprout, X } from 'lucide-react';
import { useTreeStore } from '../store/treeStore';

/** 种子 = 人生方向。固定且珍贵，所以用淡金胶囊单独表达 */
export function SeedBar({ garden = false }: { garden?: boolean }) {
  const seed = useTreeStore((s) => s.data.seed);
  const editing = useTreeStore((s) => s.seedEditing);
  const setSeedEditing = useTreeStore((s) => s.setSeedEditing);
  const updateSeed = useTreeStore((s) => s.updateSeed);
  const hasGuidebook = useTreeStore((s) => s.guidebook !== null);
  const setGuideViewer = useTreeStore((s) => s.setGuideViewer);
  const [title, setTitle] = useState(seed.title);
  const [description, setDescription] = useState(seed.description);
  useEffect(() => {
    if (!editing) return;
    setTitle(seed.title);
    setDescription(seed.description);
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setSeedEditing(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [editing, setSeedEditing, seed.title, seed.description]);

  const open = () => {
    setTitle(seed.title);
    setDescription(seed.description);
    setSeedEditing(true);
  };

  const save = () => {
    if (!title.trim()) return;
    updateSeed(title, description);
  };

  return (
    <div className={garden ? 'garden-seed' : 'relative flex min-w-0 flex-1 items-center gap-1.5 sm:flex-none sm:gap-2'}>
      <button
        onClick={open}
        className={garden ? 'garden-seed-card' : 'seed-glass group flex w-full min-w-0 max-w-full items-center gap-2 rounded-full py-2 pl-3 pr-3 transition hover:brightness-[1.02] sm:w-auto sm:max-w-[min(38vw,280px)] sm:gap-2.5 sm:pl-4 sm:pr-3.5'}
        aria-label={`我的种子：${seed.title}，点击编辑`}
      >
        {garden ? <img className="garden-seed-art" src="/life-tree/seed.png" alt="" /> : <Sprout size={18} className="shrink-0 text-tree-green" />}
        {garden ? <span className="garden-seed-copy"><strong>种子</strong><span>{seed.title}</span></span> : <><span className="hidden shrink-0 text-[12px] font-medium text-tree-goldDeep/80 sm:inline">我的种子</span><span className="min-w-0 truncate text-[14px] font-semibold text-[#6E5316] md:text-[15px]">{seed.title}</span></>}
        <Pencil size={13} className="shrink-0 text-tree-goldDeep/60 transition group-hover:text-tree-goldDeep" />
      </button>

      {hasGuidebook && (
        <button
          onClick={() => setGuideViewer(true)}
          className="seed-glass flex shrink-0 items-center justify-center rounded-full p-2 text-[#7a5a1e] transition hover:brightness-[1.03]"
          aria-label="翻开种植指导书"
          title="种植指导书"
        >
          <ScrollText size={15} />
        </button>
      )}

        {editing && createPortal(
          <>
          <div className="fixed inset-0 z-[58] bg-[#244937]/20" onClick={() => setSeedEditing(false)} aria-hidden />
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 0.18 }}
              role="dialog"
              aria-modal="true"
              aria-label="编辑人生种子"
              className={garden ? 'glass-deep garden-seed-editor' : 'glass-deep absolute left-0 top-full z-[59] mt-2 w-[min(92vw,400px)] rounded-2xl p-4'}
            >
              <p className="text-[12px] font-semibold text-tree-goldDeep">🌱 我的种子（人生方向）</p>
              <label className="mt-3 block text-[12px] font-medium text-tree-sub" htmlFor="seed-title">
                我想成为
              </label>
              <input
                id="seed-title"
                autoFocus
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={40}
                className="field-input mt-1.5"
                placeholder="成为一个怎样的人？"
              />
              <label className="mt-3 block text-[12px] font-medium text-tree-sub" htmlFor="seed-desc">
                为什么是它
              </label>
              <textarea
                id="seed-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                maxLength={120}
                className="field-input scroll-soft mt-1.5 resize-none"
                placeholder="一句话写给未来的自己"
              />
              <div className="mt-3 flex justify-end gap-2">
                <button
                  onClick={() => setSeedEditing(false)}
                  className="flex items-center gap-1 rounded-full px-3 py-1.5 text-[13px] text-tree-sub transition hover:bg-black/5"
                >
                  <X size={14} /> 取消
                </button>
                <button
                  onClick={save}
                  disabled={!title.trim()}
                  className="flex items-center gap-1 rounded-full bg-tree-btn px-4 py-1.5 text-[13px] font-semibold text-white transition hover:brightness-105 disabled:opacity-40"
                >
                  <Check size={14} /> 种下
                </button>
              </div>
            </motion.div>
          </>, document.querySelector('.life-tree-root') ?? document.body
        )}
    </div>
  );
}
