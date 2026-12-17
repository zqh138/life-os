import { useEffect, useState } from 'react';
import { ArrowRight, RefreshCw, Sparkles, Sprout, X } from 'lucide-react';
import { useTreeStore } from '../../store/treeStore';
import { generateAiSuggestions, generateSuggestions } from '../../services/aiService';
import type { AISuggestion } from '../../lib/types';
import { AISuggestionCard } from './AISuggestionCard';

export function AISproutPanel({ embedded = false }: { embedded?: boolean }) {
  const open = useTreeStore((s) => s.aiPanelOpen);
  const setOpen = useTreeStore((s) => s.setAIPanel);
  const data = useTreeStore((s) => s.data);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<AISuggestion[]>([]);
  const [revision, setRevision] = useState(0);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<AISuggestion[] | null>(null);
  const [aiErr, setAiErr] = useState('');
  const visible = embedded || open;

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setLoading(true);
    void generateSuggestions(data).then((res) => {
      if (!cancelled) { setSuggestions(res); setLoading(false); }
    });
    return () => { cancelled = true; };
  }, [visible, data, revision]);

  const askAi = async () => {
    setAiLoading(true); setAiErr('');
    try { setAiSuggestions(await generateAiSuggestions(data)); }
    catch (e) { setAiErr(e instanceof Error ? e.message : String(e)); }
    finally { setAiLoading(false); }
  };

  useEffect(() => {
    if (embedded || !open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [embedded, open, setOpen]);

  if (!visible) return null;
  return <>
    {!embedded && <div className="garden-panel-scrim" onClick={() => setOpen(false)} aria-hidden />}
    <aside className={`garden-gardeners${embedded ? '' : ' garden-panel garden-sheet scroll-soft'}`} role={embedded ? undefined : 'dialog'} aria-modal={embedded ? undefined : true} aria-label="园丁建议">
      {!embedded && <div className="garden-panel-heading"><h2>让 AI 催芽</h2><button className="garden-icon-button" onClick={() => setOpen(false)} aria-label="关闭园丁"><X size={18} /></button></div>}
      <section className="garden-panel garden-local-panel">
        <div className="garden-panel-heading"><div><h2><Sprout size={22} />本地小园丁</h2><p>基于你现有的树，找到下一步</p></div><button className="garden-icon-button" disabled={loading} onClick={() => setRevision((v) => v + 1)} aria-label="刷新本地建议"><RefreshCw size={15} /></button></div>
        {loading ? <p className="garden-empty-copy" role="status">正在看看哪根枝需要浇水…</p> : <ul className="garden-suggestion-grid">{suggestions.map((s, i) => <AISuggestionCard key={s.id} suggestion={s} index={i} />)}</ul>}
      </section>
      <section className="garden-panel garden-ai-panel">
        <div className="garden-panel-heading"><div><h2><Sparkles size={21} />真 AI 园丁</h2><p>手动触发 · 建议由你确认后再采纳</p></div><button className="garden-button ai" disabled={aiLoading} onClick={() => void askAi()}><Sparkles size={14} />{aiLoading ? '思考中…' : aiSuggestions ? '换一批' : '深度看看'}<ArrowRight size={14} /></button></div>
        {aiLoading && <p className="garden-empty-copy" role="status">正在阅读种子、根系和枝条，寻找具体的下一步…</p>}
        {!aiSuggestions && !aiLoading && <p className="garden-ai-intro">把愿望、为什么做、期待的果实连起来，给你 3 条有依据的建议。</p>}
        {aiErr === 'not-configured' ? <p className="garden-error" role="alert">先连接你使用的 AI 模型。<button onClick={() => window.dispatchEvent(new CustomEvent('life-os-nav', { detail: { page: 'settings' } }))}>去设置</button></p> : aiErr && <p className="garden-error" role="alert">{aiErr}<button disabled={aiLoading} onClick={() => void askAi()}>重试</button></p>}
        {aiSuggestions && !aiLoading && <ul className="garden-suggestion-grid">{aiSuggestions.map((s, i) => <AISuggestionCard key={s.id} suggestion={s} index={i} />)}</ul>}
      </section>
    </aside>
  </>;
}
