import { useEffect } from 'react';
import { useServerState } from '../../api';
import { TreeApp } from './components/TreeApp';
import { useTreeStore } from './store/treeStore';
import { projectLifeTree } from './lib/projectTree';
import './tree.css';

/**
 * 人生大树：纯投影页。
 * 枝/叶/花/果/根全部由 projects / actions / decisions / principles 实时推导，
 * 只有种子与根系校准存在 life_tree 表（state.lifeTree）。
 * 任何写操作成功后 write() 会广播新 ServerState，这里重新投影、整树替换。
 */
export default function LifeTreePage() {
  const state = useServerState();

  useEffect(() => {
    if (!state) return;
    const data = projectLifeTree({
      projects: state.projects,
      actions: state.actions,
      decisions: state.decisions,
      principles: state.principles,
      meta: state.lifeTree,
      now: Date.now(),
    });
    useTreeStore
      .getState()
      .hydrate(data, state.lifeTree?.rootOverrides ?? {}, state.lifeTree?.guidebook ?? null);
  }, [state]);

  if (!state) return <p className="p-6 text-sm text-slate-500" role="status">正在读取人生大树的真实记录…若长时间未显示，请确认后端已启动。</p>;
  return <TreeApp />;
}
