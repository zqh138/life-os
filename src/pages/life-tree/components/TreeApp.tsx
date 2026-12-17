import { CalendarDays, Network, Plus, Sparkles, TreePine } from 'lucide-react';
import { useTreeStore } from '../store/treeStore';
import { useTreeSaveStatus } from '../services/saveBridge';
import { LifeTree } from './LifeTree/LifeTree';
import { BranchDrawer } from './BranchDrawer';
import { RootsPanel } from './RootsPanel';
import { AISproutPanel } from './AI/AISproutPanel';
import { CreateBranchModal } from './Modals/CreateBranchModal';
import { GuidebookRitual } from './Guidebook/GuidebookRitual';
import { GuidebookViewer } from './Guidebook/GuidebookViewer';
import '../living-tree.css';

export function TreeApp() {
  const openModal = useTreeStore((s) => s.openModal);
  const setAIPanel = useTreeStore((s) => s.setAIPanel);
  const setRootsOpen = useTreeStore((s) => s.setRootsOpen);
  const status = useTreeSaveStatus();
  const date = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' }).format(new Date());

  return (
    <div className="life-tree-root garden-app">
      <header className="garden-header">
        <div className="garden-brand"><TreePine size={28} /><div><h1>人生大树</h1><p>把想要的人生，种成一棵树</p></div></div>
        <div className="garden-header-actions">
          <span className="garden-date"><CalendarDays size={15} />{date}</span>
          {status !== 'idle' && <span className={`garden-save ${status}`} role="status">{status === 'saving' ? '保存中…' : status === 'saved' ? '已保存' : '保存失败，自动重试中'}</span>}
          <button className="garden-button subtle" onClick={() => setRootsOpen(true)} aria-label="查看根系"><Network size={16} /><span>根系</span></button>
          <button className="garden-button ai garden-mobile-ai" onClick={() => setAIPanel(true)} aria-label="让 AI 催芽"><Sparkles size={16} /></button>
          <button className="garden-button primary" onClick={() => openModal({ type: 'createBranch' })}><Plus size={16} /><span>种新枝</span></button>
        </div>
      </header>
      <main className="garden-workspace">
        <LifeTree />
        <div className="garden-sidebar scroll-soft"><BranchDrawer embedded /><AISproutPanel embedded /></div>
      </main>
      <div className="garden-mobile-panels"><BranchDrawer /><AISproutPanel /></div>
      <RootsPanel /><CreateBranchModal /><GuidebookViewer /><GuidebookRitual />
    </div>
  );
}
