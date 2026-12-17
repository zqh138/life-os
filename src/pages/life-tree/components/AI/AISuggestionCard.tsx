
import { useState } from 'react';
import { motion } from 'framer-motion';
import { Apple, Check, Droplets, Leaf, Pencil, Sparkles, Sprout } from 'lucide-react';
import type { AISuggestion } from '../../lib/types';
import { useTreeStore } from '../../store/treeStore';

const KIND_META: Record<
  AISuggestion['kind'],
  { icon: typeof Droplets; bg: string; fg: string }
> = {
  stagnant: { icon: Droplets, bg: 'bg-tree-gold/15', fg: 'text-[#8A6B1E]' },
  'no-fruit': { icon: Apple, bg: 'bg-[#D9533C]/12', fg: 'text-[#B4452F]' },
  prune: { icon: Check, bg: 'bg-black/5', fg: 'text-tree-sub' },
  'seed-align': { icon: Sparkles, bg: 'bg-tree-green/12', fg: 'text-tree-green' },
  'new-branch': { icon: Sprout, bg: 'bg-tree-green/12', fg: 'text-tree-green' },
};

export function AISuggestionCard({ suggestion, index }: { suggestion: AISuggestion; index: number }) {
  const addLeaf = useTreeStore((s) => s.addLeaf);
  const branches = useTreeStore((s) => s.data.branches);
  const openModal = useTreeStore((s) => s.openModal);
  const setPanelOpen = useTreeStore((s) => s.setAIPanel);
  const [planted, setPlanted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(suggestion.proposedLeaf?.title ?? '');
  const existing = suggestion.proposedLeaf ? branches.find((b) => b.id === suggestion.proposedLeaf!.branchId)?.leaves.some((l) => l.title === draftTitle.trim()) ?? false : false;

  const createBranch = () => {
    setPanelOpen(false);
    openModal(suggestion.prefill ? { type: 'createBranch', prefill: suggestion.prefill } : { type: 'createBranch' });
  };

  const meta = KIND_META[suggestion.kind];
  const Icon = meta.icon;
  const targetName = suggestion.branchId
    ? branches.find((b) => b.id === suggestion.branchId)?.name ?? ''
    : '';

  const plant = async () => {
    if (suggestion.proposedLeaf) {
      setBusy(true); setError('');
      try { await addLeaf(suggestion.proposedLeaf.branchId, draftTitle); setPlanted(true); }
      catch (e) { setError(e instanceof Error ? e.message : '没有保存成功，请重试'); }
      finally { setBusy(false); }
    }
  };

  return (
    <motion.li
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.08 * index, type: 'spring', stiffness: 300, damping: 26 }}
      className={`garden-suggestion-card rounded-2xl border bg-white/78 p-4 ${
        suggestion.source === 'ai' ? 'border-[#7c5cff]/30 shadow-[0_4px_18px_rgba(124,92,255,0.10)]' : 'border-black/5'
      }`}
    >
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 shrink-0 rounded-xl p-2 ${meta.bg} ${meta.fg}`}>
          <Icon size={17} />
        </span>
        <div className="min-w-0">
          {suggestion.source === 'ai' && (
            <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-[#7c5cff]/10 px-2 py-0.5 text-[10px] font-bold tracking-wide text-[#5b44c9]">
              <Sparkles size={10} /> AI
            </span>
          )}
          {suggestion.source === 'ai' && suggestion.proposedLeaf && <button className="garden-edit-suggestion" aria-label={`编辑建议：${suggestion.title}`} onClick={() => setEditing((v) => !v)}><Pencil size={13} />编辑行动</button>}
          <p className="text-[14px] font-bold leading-snug text-tree-ink">{suggestion.title}</p>
          <p className="mt-1 text-[13px] leading-relaxed text-tree-sub">{suggestion.body}</p>
          {editing && <label className="garden-draft-field">要挂上的行动<input className="field-input" value={draftTitle} maxLength={100} onChange={(e) => setDraftTitle(e.target.value)} /></label>}

          {suggestion.kind === 'new-branch' ? (
            <button
              onClick={createBranch}
              className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-tree-btn px-3.5 py-2 text-[12.5px] font-semibold text-white shadow-[0_5px_14px_rgba(63,145,66,0.26)] transition hover:brightness-105"
            >
              <Sprout size={14} />
              {suggestion.actionLabel}
            </button>
          ) : suggestion.proposedLeaf ? (
            <button
              onClick={() => void plant()}
              disabled={planted || busy || existing || !draftTitle.trim()}
              className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[12.5px] font-semibold transition ${
                planted
                  ? 'bg-tree-green/12 text-tree-green'
                  : 'bg-tree-btn text-white shadow-[0_5px_14px_rgba(63,145,66,0.26)] hover:brightness-105'
              }`}
            >
              {planted ? <Check size={14} strokeWidth={3} /> : <Leaf size={14} />}
              {busy ? '正在挂叶…' : planted || existing ? `已长到「${targetName}」上` : suggestion.actionLabel}
            </button>
          ) : (
            <button className="garden-acknowledge" disabled={acknowledged} onClick={() => setAcknowledged(true)}>{acknowledged ? '已记下' : '记下提醒'}</button>
          )}
          {error && <p className="garden-error" role="alert">{error}</p>}
        </div>
      </div>
    </motion.li>
  );
}
