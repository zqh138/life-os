import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Apple, Check, ChevronLeft, ChevronRight, Flower2, Leaf, Minus, Network, Pause, Play, Plus, RotateCcw, Sprout, X } from 'lucide-react';
import { useTreeStore } from '../../store/treeStore';
import { SeedBar } from '../SeedBar';
import type { TreePick } from '../../lib/treeMeaning';
import '../../natural-tree.css';

const NaturalTreeScene = lazy(() => import('./NaturalTreeScene'));
const PAGE_SIZE = 6;
const date = (value: number) => new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(value);

export function LifeTree() {
  const data = useTreeStore((s) => s.data);
  const selected = useTreeStore((s) => s.selectedBranchId);
  const selectedLeaf = useTreeStore((s) => s.selectedLeafId);
  const selectedFruit = useTreeStore((s) => s.selectedFruitId);
  const selectedRoot = useTreeStore((s) => s.selectedRootId);
  const rootsOpen = useTreeStore((s) => s.rootsOpen);
  const select = useTreeStore((s) => s.setSelectedBranch);
  const selectLeaf = useTreeStore((s) => s.setSelectedLeaf);
  const selectFruit = useTreeStore((s) => s.setSelectedFruit);
  const openModal = useTreeStore((s) => s.openModal);
  const selectRoot = useTreeStore((s) => s.setSelectedRoot);
  const editSeed = useTreeStore((s) => s.setSeedEditing);
  const complete = useTreeStore((s) => s.completeLeaf);
  const [page, setPage] = useState(0);
  const [archived, setArchived] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [wind, setWind] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [view, setView] = useState<{ mode: 'tree' | 'roots'; revision: number; zoom?: number }>({ mode: 'tree', revision: 0 });
  const dialog = useRef<HTMLDialogElement>(null);
  const branches = useMemo(() => data.branches.filter((b) => archived ? b.status === 'pruned' : b.status !== 'pruned'), [data.branches, archived]);
  const pages = Math.max(1, Math.ceil(branches.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const visible = useMemo(() => branches.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE), [branches, currentPage]);
  const activeBranch = data.branches.find((b) => b.id === selected);
  const activeLeaf = activeBranch?.leaves.find((l) => l.id === selectedLeaf);
  const activeFruit = activeBranch?.fruits.find((f) => f.id === selectedFruit);
  const done = branches.reduce((sum, b) => sum + b.leaves.filter((l) => l.status === 'done').length, 0);
  const fruits = branches.reduce((sum, b) => sum + b.fruits.length, 0);
  const detailIdentity = activeLeaf?.id ?? activeFruit?.id ?? null;

  useEffect(() => {
    if (!selected) return;
    const target = data.branches.find((b) => b.id === selected);
    if (!target) return;
    const isArchived = target.status === 'pruned';
    setArchived(isArchived);
    const group = data.branches.filter((b) => isArchived ? b.status === 'pruned' : b.status !== 'pruned');
    setPage(Math.floor(group.findIndex((b) => b.id === selected) / PAGE_SIZE));
  }, [selected, data.branches]);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    setError('');
    if (detailIdentity) { if (!element.open) element.showModal(); }
    else element.close();
  }, [detailIdentity]);

  function closeDetail() { selectLeaf(null); selectFruit(null); }
  function changeView(mode: 'tree' | 'roots', zoom?: number) { setView((v) => ({ mode, zoom, revision: v.revision + 1 })); }
  function pick(value: TreePick) {
    if (value.kind === 'clear') { select(null); closeDetail(); return; }
    if (value.kind === 'seed') { closeDetail(); editSeed(true); return; }
    if (value.kind === 'root') { closeDetail(); selectRoot(value.id); return; }
    if (value.kind === 'branch') { closeDetail(); select(value.id); return; }
    select(value.branchId);
    if (value.kind === 'leaf') selectLeaf(value.id);
    else if (value.kind === 'fruit') selectFruit(value.id);
    else openModal({ type: 'createLeaf', branchId: value.branchId });
  }
  async function finish(id: string) {
    setPending(true); setError('');
    try { await complete(id); closeDetail(); }
    catch (e) { setError(e instanceof Error ? e.message : '行动没有保存成功，请重试'); }
    finally { setPending(false); }
  }

  return <section className="garden-stage n-tree-stage" aria-label="人生大树交互画布">
    <div className="n-tree-toolbar">
      <div className="garden-segments" aria-label="枝条范围"><button aria-pressed={!archived} onClick={() => { select(null); setArchived(false); setPage(0); changeView('tree'); }}>我的树</button><button aria-pressed={archived} onClick={() => { select(null); setArchived(true); setPage(0); changeView('tree'); }}>已修剪</button></div>
      <span>枝是项目 · 叶是行动 · 根是原则</span>
      <button className="n-tree-wind" aria-pressed={wind} onClick={() => setWind(!wind)}>{wind ? <Pause size={14} /> : <Play size={14} />}{wind ? '暂停微风' : '开启微风'}</button>
    </div>
    <Suspense fallback={<div className="n-tree-viewport"><p className="n-tree-loading">正在加载可交互的大树…</p></div>}><NaturalTreeScene branches={visible} roots={data.roots} selected={rootsOpen ? selectedRoot : selectedLeaf ?? selectedFruit ?? selected} wind={wind} view={view} onPick={pick} /></Suspense>
    {!branches.length && <div className="n-tree-empty"><Sprout size={22} /><h2>{archived ? '没有修剪过的枝' : '让愿望长出第一根枝'}</h2><p>{archived ? '归档项目的行动与成果仍会保留。' : '先种一个真实项目，再挂上第一件小事。'}</p>{!archived && <button className="garden-button primary" onClick={() => openModal({ type: 'createBranch' })}>种第一根枝</button>}</div>}
    <div className="n-tree-controls" aria-label="大树视图"><button onClick={() => changeView('tree')}><RotateCcw size={15} />全树</button><button aria-pressed={view.mode === 'roots'} disabled={!data.roots.length} onClick={() => changeView('roots')}><Network size={15} />看根系</button><button aria-label="放大大树" onClick={() => changeView(view.mode, .8)}><Plus size={16} /></button><button aria-label="缩小大树" onClick={() => changeView(view.mode, 1.25)}><Minus size={16} /></button></div>
    <div className="n-tree-seed"><SeedBar garden /></div>
    <div className="n-tree-root-links" aria-label="原则根系快捷入口">{data.roots.map((root) => <button key={root.id} aria-pressed={rootsOpen && selectedRoot === root.id} onClick={() => selectRoot(root.id)}>{root.name}<small>{root.strength}</small></button>)}</div>
    <footer className="n-tree-footer"><div className="garden-tree-counts"><span><Sprout size={14} />{branches.length} 项目</span><span><Flower2 size={14} />{done} 花</span><span><Apple size={14} />{fruits} 果</span></div><div className="garden-pagination"><button disabled={currentPage === 0} onClick={() => { select(null); setPage(currentPage - 1); }} aria-label="上一组枝条"><ChevronLeft size={17} /></button><span>{currentPage + 1} / {pages}</span><button disabled={currentPage + 1 >= pages} onClick={() => { select(null); setPage(currentPage + 1); }} aria-label="下一组枝条"><ChevronRight size={17} /></button></div></footer>
    <details className="n-tree-directory"><summary>全部枝叶与成果 · {branches.reduce((n, b) => n + b.leaves.length, 0)} 个行动</summary><p>树冠叶片是所属项目行动的点击入口，不按植物叶片数量计算行动。白点叶片 / 花朵对应独立记录；完整记录都在这里。</p>{branches.map((branch) => <section key={branch.id}><button className="n-directory-project" aria-pressed={selected === branch.id} onClick={() => pick({ kind: 'branch', id: branch.id })}><Sprout size={16} />{branch.name}</button><ul>{branch.leaves.map((leaf) => <li key={leaf.id}><button onClick={() => pick({ kind: 'leaf', id: leaf.id, branchId: branch.id })}>{leaf.status === 'done' ? <Flower2 size={15} /> : <Leaf size={15} />}{leaf.title}</button></li>)}{branch.fruits.map((fruit) => <li key={fruit.id}><button onClick={() => pick({ kind: 'fruit', id: fruit.id, branchId: branch.id })}><Apple size={15} />{fruit.type === 'golden' ? '金果' : '成果'} · {fruit.title}</button></li>)}</ul>{branch.status !== 'pruned' && <button className="n-directory-add" onClick={() => pick({ kind: 'addLeaf', branchId: branch.id })}><Plus size={14} />挂叶子</button>}</section>)}</details>
    <dialog className="n-tree-detail" ref={dialog} aria-label={activeLeaf ? `行动详情：${activeLeaf.title}` : activeFruit ? `成果详情：${activeFruit.title}` : '成长记录'} onCancel={(e) => { e.preventDefault(); closeDetail(); }} onClick={(e) => { if (e.target === e.currentTarget) { const box = e.currentTarget.getBoundingClientRect(); if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) closeDetail(); } }}>
      <button className="n-tree-close" aria-label="关闭成长记录" onClick={closeDetail}><X size={18} /></button>
      {activeLeaf && activeBranch && <><p className="n-detail-source">{activeBranch.name} · {activeLeaf.status === 'done' ? '行动已开花' : '一片行动叶子'}</p><h2>{activeLeaf.title}</h2>{activeLeaf.description && <p>{activeLeaf.description}</p>}<p>{activeLeaf.status === 'done' ? `完成于 ${date(activeLeaf.completedAt ?? activeLeaf.createdAt)}。这朵花来自已经完成的真实行动。` : '确认完成这一步后，行动会保存到数据库，叶片会变成花朵。'}</p>{activeLeaf.status === 'todo' && activeBranch.status !== 'pruned' && <button className="garden-button primary" disabled={pending} onClick={() => void finish(activeLeaf.id)}><Check size={16} />{pending ? '保存中…' : '完成行动，让它开花'}</button>}</>}
      {activeFruit && activeBranch && <><p className="n-detail-source">{activeBranch.name} · {activeFruit.type === 'golden' ? '已复盘的决策实验' : '已完成的项目'}</p><h2>{activeFruit.title}</h2><p>{activeFruit.description || '已有完成记录，尚未填写更多成果说明。'}</p><p className="n-detail-source">记录时间：{date(activeFruit.createdAt)}<br />来源：{activeFruit.type === 'golden' ? `决策 #${activeFruit.id.slice(2)} 的实际结果` : `项目 #${activeBranch.id.slice(1)} 的完成记录`}，不是 AI 自动生成的成果。</p>{activeFruit.type === 'golden' && <button className="garden-button subtle" onClick={() => { closeDetail(); window.dispatchEvent(new CustomEvent('life-os-nav', { detail: { page: 'decision' } })); }}>到决策台核对证据</button>}</>}
      {activeBranch && <button className="n-detail-back" onClick={() => { closeDetail(); select(activeBranch.id); }}>查看这根枝的完整记录 →</button>}
      {error && <p className="garden-error" role="alert">{error}</p>}
    </dialog>
  </section>;
}
