import { useEffect, useState } from 'react';
import { Apple, Check, Flower2, Leaf, Pencil, Plus, Scissors, Sprout, X } from 'lucide-react';
import { useTreeStore } from '../store/treeStore';
import { write } from '../../../api';
import { projectIdOf } from '../lib/projectTree';

const STATUS_LABEL = { growing: '生长中', flowering: '花期', fruiting: '已结果', stagnant: '休息中', dormant: '休眠中', pruned: '已修剪' };

export function BranchDrawer({ embedded = false }: { embedded?: boolean }) {
  const branch = useTreeStore((s) => s.data.branches.find((b) => b.id === s.selectedBranchId));
  const select = useTreeStore((s) => s.setSelectedBranch);
  const selectedLeaf = useTreeStore((s) => s.selectedLeafId);
  const selectedFruit = useTreeStore((s) => s.selectedFruitId);
  const selectLeaf = useTreeStore((s) => s.setSelectedLeaf);
  const selectFruit = useTreeStore((s) => s.setSelectedFruit);
  const completeLeaf = useTreeStore((s) => s.completeLeaf);
  const completeProject = useTreeStore((s) => s.completeProject);
  const pruneBranch = useTreeStore((s) => s.pruneBranch);
  const wakeBranch = useTreeStore((s) => s.wakeBranch);
  const openModal = useTreeStore((s) => s.openModal);
  const [editing, setEditing] = useState(false);
  const [why, setWhy] = useState('');
  const [expectedFruit, setExpectedFruit] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<'prune' | 'fruit' | null>(null);

  useEffect(() => { setEditing(false); setError(''); setConfirm(null); }, [branch?.id]);
  useEffect(() => {
    if (!branch || selectedLeaf || selectedFruit) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setEditing(false); setConfirm(null); select(null); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [branch, selectedLeaf, selectedFruit, select]);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await fn(); setConfirm(null); }
    catch (e) { setError(e instanceof Error ? e.message : '保存失败，请重试'); }
    finally { setBusy(false); }
  }

  if (!branch) return embedded ? <section className="garden-panel garden-branch-placeholder"><Sprout size={26} /><h2>每根枝，都有自己的方向</h2><p>点一下树上的枝条，看看它为什么种下、期待什么果实，以及下一片叶子。</p><button className="garden-button subtle" onClick={() => openModal({ type: 'createBranch' })}><Plus size={15} />种一根新枝</button></section> : null;

  if (!embedded && (selectedLeaf || selectedFruit)) return null;

  function edit() { setWhy(branch!.why); setExpectedFruit(branch!.expectedFruit); setEditing(true); }
  async function save() {
    await write({ kind: 'project.update', id: projectIdOf(branch!.id), title: branch!.name, objective: branch!.description, why: why.trim(), expectedFruit: expectedFruit.trim(), dueAt: branch!.dueAt, status: branch!.status === 'pruned' ? 'archived' : branch!.status === 'dormant' ? 'paused' : branch!.status === 'fruiting' ? 'completed' : 'active' });
    setEditing(false);
  }

  return <>
    {!embedded && <div className="garden-panel-scrim" onClick={() => select(null)} aria-hidden />}
    <aside className={`garden-panel garden-branch-detail${embedded ? '' : ' garden-sheet'}`} role={embedded ? undefined : 'dialog'} aria-modal={embedded ? undefined : true} aria-label={`分枝详情：${branch.name}`}>
      <div className="garden-panel-heading"><div><h2><Sprout size={21} />这根枝 · {branch.name}</h2><span className="garden-branch-status">{STATUS_LABEL[branch.status]} · {branch.leaves.filter((l) => l.status === 'done').length}/{branch.leaves.length} 片叶子开花</span></div><button className="garden-icon-button" onClick={() => select(null)} aria-label="关闭详情"><X size={18} /></button></div>
      <div className="garden-detail-scroll scroll-soft">
        {branch.description && <p className="garden-branch-description">{branch.description}</p>}
        {editing ? <form className="garden-branch-edit" onSubmit={(e) => { e.preventDefault(); void act(save); }}><label>为什么种<textarea className="field-input" value={why} onChange={(e) => setWhy(e.target.value)} rows={2} maxLength={120} /></label><label>期待果实<input className="field-input" value={expectedFruit} onChange={(e) => setExpectedFruit(e.target.value)} maxLength={120} /></label><div className="garden-inline-actions"><button className="garden-button primary" disabled={busy} type="submit"><Check size={14} />{busy ? '保存中…' : '保存'}</button><button type="button" className="garden-button subtle" onClick={() => setEditing(false)}>取消</button></div></form> : <div className="garden-branch-meta"><div><Leaf size={18} /><div><span>为什么种</span><p>{branch.why || '写下它与你的人生方向的关系'}</p></div><button className="garden-icon-button" aria-label="编辑为什么种" onClick={edit}><Pencil size={14} /></button></div><div><Apple size={18} /><div><span>期待果实</span><p>{branch.expectedFruit || '事情做成那天，会收获什么？'}</p></div><button className="garden-icon-button" aria-label="编辑期待果实" onClick={edit}><Pencil size={14} /></button></div></div>}
        <div className="garden-list-heading"><h3>叶子清单 <span>({branch.leaves.filter((l) => l.status === 'done').length}/{branch.leaves.length})</span></h3></div>
        <ul className="garden-detail-leaves">{branch.leaves.map((l) => <li key={l.id}><button className={`garden-detail-check${l.status === 'done' ? ' checked' : ''}`} disabled={l.status === 'done' || busy || branch.status === 'pruned'} aria-label={l.status === 'done' ? `已完成：${l.title}` : `完成行动：${l.title}`} onClick={() => void act(() => completeLeaf(l.id))}>{l.status === 'done' && <Check size={13} />}</button><button className={`n-leaf-title${l.status === 'done' ? ' is-done' : ''}`} aria-label={`查看行动：${l.title}`} onClick={() => selectLeaf(l.id)}>{l.title}{l.description && <small>{l.description}</small>}</button>{l.status === 'done' && <Flower2 size={14} className="garden-flower-icon" />}</li>)}{!branch.leaves.length && <li className="garden-empty-copy">挂一件小事，让这根枝开始生长。</li>}</ul>
        {branch.fruits.length > 0 && <ul className="garden-detail-fruits">{branch.fruits.map((f) => <li key={f.id}><Apple size={16} /><div><button aria-label={`查看成果：${f.title}`} onClick={() => selectFruit(f.id)}><strong>{f.title}</strong></button>{f.description && <p>{f.description}</p>}</div>{f.type === 'golden' && <span>已验证</span>}</li>)}</ul>}
      </div>
      {error && <p className="garden-error" role="alert">{error}</p>}
      {branch.status !== 'pruned' && <div className="garden-detail-actions"><button className="garden-button primary" disabled={busy} onClick={() => openModal({ type: 'createLeaf', branchId: branch.id })}><Plus size={16} />挂叶子</button>{branch.status === 'dormant' ? <button className="garden-button subtle" disabled={busy} onClick={() => void act(() => wakeBranch(branch.id))}>唤醒</button> : branch.status !== 'fruiting' && <button className="garden-button subtle" disabled={busy} onClick={() => setConfirm('fruit')}><Apple size={14} />结果</button>}<button className="garden-button subtle" disabled={busy} onClick={() => setConfirm('prune')}><Scissors size={15} />修剪</button></div>}
      {confirm && <div className="garden-confirm" role="alert"><p>{confirm === 'prune' ? '修剪会归档这个项目，叶子和记录仍会保留。' : '确认这个项目已经真正完成？确认后会长出果实。'}</p><div className="garden-inline-actions"><button className="garden-button primary" disabled={busy} onClick={() => void act(() => confirm === 'prune' ? pruneBranch(branch.id) : completeProject(branch.id))}>{busy ? '保存中…' : '确认'}</button><button className="garden-button subtle" onClick={() => setConfirm(null)}>取消</button></div></div>}
    </aside>
  </>;
}
