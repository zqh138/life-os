import { useEffect, useRef, useState } from 'react';
import { createNaturalScene } from './naturalScene';
import type { Branch, RootNode } from '../../lib/types';
import type { TreePick } from '../../lib/treeMeaning';

export default function NaturalTreeScene({ branches, roots, selected, wind, view, onPick }: {
  branches: Branch[]; roots: RootNode[]; selected: string | null; wind: boolean;
  view: { mode: 'tree' | 'roots'; revision: number; zoom?: number }; onPick: (pick: TreePick) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof createNaturalScene> | null>(null);
  const pick = useRef(onPick);
  const [hint, setHint] = useState('拖动旋转 · 滚轮 / 双指缩放 · 点空白取消选择');
  const [error, setError] = useState('');
  useEffect(() => { pick.current = onPick; }, [onPick]);
  useEffect(() => {
    try { scene.current = createNaturalScene(viewport.current!, labels.current!, (value) => pick.current(value), setHint); }
    catch { setError('当前浏览器无法显示 3D 树。下方完整清单仍可查看和操作全部记录。'); }
    return () => { scene.current?.dispose(); scene.current = null; };
  }, []);
  useEffect(() => { scene.current?.setData(branches, roots); }, [branches, roots]);
  useEffect(() => { scene.current?.setSelected(selected); }, [selected]);
  useEffect(() => { scene.current?.setWind(wind); }, [wind]);
  useEffect(() => { if (view.zoom) scene.current?.zoom(view.zoom); else scene.current?.fit(view.mode); }, [view]);
  return <div className="n-tree-viewport" ref={viewport}>
    <div className="n-tree-labels" ref={labels} />
    {error ? <p className="n-tree-loading" role="alert">{error}</p> : <p className="n-tree-loading">正在生长出大树…</p>}
    <p className="n-tree-hint" role="status">{hint}</p>
  </div>;
}
