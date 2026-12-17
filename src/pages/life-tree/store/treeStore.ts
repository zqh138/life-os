import { create } from 'zustand';
import { write } from '../../../api';
import type { Guidebook, LifeTreeData } from '../lib/types';
import { actionIdOf, branchIdOf, buildMeta, projectIdOf, projectLifeTree } from '../lib/projectTree';
import { scheduleMetaSave } from '../services/saveBridge';

/** 建枝弹窗的预填内容（来自指导书第五节的「采纳」） */
export type BranchPrefill = Partial<{
  name: string;
  description: string;
  why: string;
  expectedFruit: string;
  firstLeaf: string;
}>;

export type ModalState =
  | { type: 'createBranch'; prefill?: BranchPrefill }
  | { type: 'createLeaf'; branchId: string }
  | null;

interface TreeState {
  data: LifeTreeData;
  /** 根系扎实度手动校准（key = 原则分类），随 life_tree meta 落库 */
  rootOverrides: Record<string, number>;
  /** 已装订的种植指导书，水合自 life_tree meta */
  guidebook: Guidebook | null;
  selectedBranchId: string | null;
  /** 选中的待办叶（弹出任务卡）；与 selectedBranchId 同时存在 */
  selectedLeafId: string | null;
  selectedFruitId: string | null;
  /** 刚创建、需要播放生长动画的枝；刷新后丢失（不持久化） */
  newBranchId: string | null;
  aiPanelOpen: boolean;
  rootsOpen: boolean;
  selectedRootId: string | null;
  seedEditing: boolean;
  /** 播种仪式（全屏卷轴）：种下或改种种子后自动打开 */
  guideRitualOpen: boolean;
  /** 指导书回看弹层（卷轴图标打开，非全屏仪式） */
  guideViewerOpen: boolean;
  modal: ModalState;

  /** 每次 ServerState 刷新都用投影结果整体替换（纯派生，不存在回显覆盖编辑） */
  hydrate: (
    data: LifeTreeData,
    rootOverrides: Record<string, number>,
    guidebook: Guidebook | null,
  ) => void;
  setSelectedBranch: (id: string | null) => void;
  setSelectedLeaf: (id: string | null) => void;
  setSelectedFruit: (id: string | null) => void;
  setAIPanel: (open: boolean) => void;
  setRootsOpen: (open: boolean) => void;
  setSelectedRoot: (id: string) => void;
  setSeedEditing: (open: boolean) => void;
  setGuideRitual: (open: boolean) => void;
  setGuideViewer: (open: boolean) => void;
  openModal: (m: Exclude<ModalState, null>) => void;
  closeModal: () => void;

  /** 以下 mutation 全部写真实表（projects / actions），成功后由 ServerState 回灌投影 */
  updateSeed: (title: string, description: string) => void;
  /** 装订指导书：确认后覆盖旧书并落库 */
  bindGuidebook: (book: Guidebook) => void;
  addBranch: (input: { name: string; description: string; why: string; expectedFruit: string; firstLeaf: string }) => Promise<void>;
  addLeaf: (branchId: string, title: string) => Promise<void>;
  completeLeaf: (leafId: string) => Promise<void>;
  /** 结个果实 = 项目真正做成，标记 completed，枝头长出红果 */
  completeProject: (branchId: string) => Promise<void>;
  pruneBranch: (branchId: string) => Promise<void>;
  wakeBranch: (branchId: string) => Promise<void>;
  setRootStrength: (rootId: string, strength: number) => void;
}

/** root-${category} → category */
function categoryOfRoot(rootId: string): string {
  return rootId.startsWith('root-') ? rootId.slice(5) : rootId;
}

export const useTreeStore = create<TreeState>()((set, get) => ({
  // No illustrative projects/actions may become clickable real record targets.
  data: projectLifeTree({ projects: [], actions: [], decisions: [], principles: [], meta: null, now: Date.now() }),
  rootOverrides: {},
  guidebook: null,
  selectedBranchId: null,
  selectedLeafId: null,
  selectedFruitId: null,
  newBranchId: null,
  aiPanelOpen: false,
  rootsOpen: false,
  selectedRootId: null,
  seedEditing: false,
  guideRitualOpen: false,
  guideViewerOpen: false,
  modal: null,

  hydrate: (data, rootOverrides, guidebook) => set({ data, rootOverrides, guidebook }),

  setSelectedBranch: (id) => set(id === get().selectedBranchId ? { selectedBranchId: id } : { selectedBranchId: id, selectedLeafId: null, selectedFruitId: null }),
  setSelectedLeaf: (id) => set({ selectedLeafId: id, selectedFruitId: null }),
  setSelectedFruit: (id) => set({ selectedFruitId: id, selectedLeafId: null }),
  setAIPanel: (open) => set({ aiPanelOpen: open }),
  setRootsOpen: (open) => set({ rootsOpen: open }),
  setSelectedRoot: (id) => set({ selectedRootId: id, rootsOpen: true }),
  setSeedEditing: (open) => set({ seedEditing: open }),
  setGuideRitual: (open) => set({ guideRitualOpen: open }),
  setGuideViewer: (open) => set({ guideViewerOpen: open }),
  openModal: (m) => set({ modal: m }),
  closeModal: () => set({ modal: null }),

  updateSeed: (title, description) => {
    const data: LifeTreeData = {
      ...get().data,
      seed: { ...get().data.seed, title: title.trim(), description: description.trim() },
    };
    // 保存种子（不动旧指导书）+ 自动进入播种仪式（每次改种都重新生成，旧书在用户装订前不会被覆盖）
    set({ data, seedEditing: false, guideRitualOpen: true });
    scheduleMetaSave(buildMeta(data.seed, get().rootOverrides, get().guidebook));
  },

  bindGuidebook: (book) => {
    set({ guidebook: book });
    scheduleMetaSave(buildMeta(get().data.seed, get().rootOverrides, book));
  },

  addBranch: async ({ name, description, why, expectedFruit, firstLeaf }) => {
    const { projectId } = await write({
      kind: 'project.sprout',
      title: name.trim(),
      objective: description.trim(),
      why: why.trim(),
      expectedFruit: expectedFruit.trim(),
      firstActionTitle: firstLeaf.trim(),
    });
    set({
      modal: null,
      selectedBranchId: typeof projectId === 'number' ? branchIdOf(projectId) : null,
      newBranchId: typeof projectId === 'number' ? branchIdOf(projectId) : null,
    });
  },

  addLeaf: async (branchId, title) => {
    await write({ kind: 'action.add', title: title.trim(), projectId: projectIdOf(branchId) });
  },

  completeLeaf: async (leafId) => {
    await write({ kind: 'action.complete', id: actionIdOf(leafId) });
  },

  completeProject: async (branchId) => {
    const branch = get().data.branches.find((b) => b.id === branchId);
    if (!branch) return;
    await write({
      kind: 'project.update',
      id: projectIdOf(branchId),
      title: branch.name,
      objective: branch.description,
      why: branch.why,
      expectedFruit: branch.expectedFruit,
      status: 'completed',
      dueAt: branch.dueAt,
    });
  },

  pruneBranch: async (branchId) => {
    await write({ kind: 'project.archive', id: projectIdOf(branchId) });
    set({ selectedBranchId: null });
  },

  wakeBranch: async (branchId) => {
    const branch = get().data.branches.find((b) => b.id === branchId);
    if (!branch) return;
    await write({
      kind: 'project.update',
      id: projectIdOf(branchId),
      title: branch.name,
      objective: branch.description,
      why: branch.why,
      expectedFruit: branch.expectedFruit,
      status: 'active',
      dueAt: branch.dueAt,
    });
  },

  setRootStrength: (rootId, strength) => {
    const category = categoryOfRoot(rootId);
    const value = Math.max(0, Math.min(100, Math.round(strength)));
    const rootOverrides = { ...get().rootOverrides, [category]: value };
    const data: LifeTreeData = {
      ...get().data,
      roots: get().data.roots.map((r) => (r.id === rootId ? { ...r, strength: value } : r)),
    };
    set({ data, rootOverrides });
    scheduleMetaSave(buildMeta(data.seed, rootOverrides, get().guidebook));
  },
}));

/** 分枝名归一化：用于判断指导书建议的方向是否「已长出」 */
export function normalizeBranchName(name: string): string {
  return name.trim().replace(/\s+/g, '').toLowerCase();
}
