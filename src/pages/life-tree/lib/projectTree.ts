/**
 * 人生大树 · 真库投影层
 *
 * 树本体不存任何自己的数据：枝 = projects，叶 = actions，花 = 完成的行动，
 * 红果 = 完成的项目，金果 = 已复盘且有实际结果的决策实验，根 = principles 按分类聚成。
 * 只有种子（人生方向）和根系扎实度的手动校准来自 life_tree 表的 meta 文档。
 * 本模块是纯函数：同一份 ServerState 永远投影出同一棵树。
 */
import type { Action, Decision, Principle, Project } from '../../../db';
import { BRANCH_SLOTS } from './treeLayout';
import type {
  Branch,
  BranchStatus,
  Flower,
  Fruit,
  Guidebook,
  Leaf,
  LifeTreeData,
  LifeTreeMeta,
  RootNode,
  RootType,
  Seed,
} from './types';

/** 用户还没写下种子时的占位（只是引导文案，不落库） */
export const DEFAULT_SEED = {
  title: '点我写下你的种子',
  description: '你想成为一个怎样的人？',
};

export const branchIdOf = (projectId: number): string => `p${projectId}`;
export const projectIdOf = (branchId: string): number => Number(branchId.slice(1));
export const leafIdOf = (actionId: number): string => `a${actionId}`;
export const actionIdOf = (leafId: string): number => Number(leafId.slice(1));

/* ---------------- 根系：原则按分类聚合 ---------------- */

/** 宿主原则库的自由分类 → 树的九类根 */
const ROOT_TYPE_MAP: Record<string, RootType> = {
  健康: '身体',
  身体: '身体',
  运动: '身体',
  睡眠: '习惯',
  习惯: '习惯',
  学习: '知识',
  阅读: '知识',
  知识: '知识',
  工作: '核心能力',
  写作: '核心能力',
  人际: '关系',
  关系: '关系',
  消费: '财务',
  财务: '财务',
  环境: '环境',
  长期资产: '长期资产',
};

function rootTypeOf(category: string): RootType {
  return ROOT_TYPE_MAP[category] ?? '价值观';
}

/** 扎实度：底子 35 + 原则数量（≤40）+ 被调用次数（≤25），手动校准优先 */
function deriveRootStrength(count: number, totalUsage: number, override?: number): number {
  if (typeof override === 'number' && Number.isFinite(override)) return Math.max(0, Math.min(100, Math.round(override)));
  return Math.min(95, 35 + Math.min(count * 12, 40) + Math.min(totalUsage * 3, 25));
}

function projectRoots(principles: Principle[], overrides: Record<string, number>): RootNode[] {
  // archived 原则不进根系；同分类聚成一条根，保持服务端 category, id 的排序
  const groups = new Map<string, Principle[]>();
  for (const p of principles) {
    if (p.lifecycleStatus === 'archived') continue;
    const list = groups.get(p.category) ?? [];
    list.push(p);
    groups.set(p.category, list);
  }

  const roots: RootNode[] = [];
  for (const [category, list] of groups as Map<string, Principle[]>) {
    const usage = list.reduce((n, p) => n + (p.usageCount ?? 0), 0);
    const draftCount = list.filter((p) => p.lifecycleStatus !== 'formal').length;
    roots.push({
      id: `root-${category}`,
      name: category,
      type: rootTypeOf(category),
      description:
        `${list.length} 条原则 · 被调用 ${usage} 次` + (draftCount > 0 ? ` · ${draftCount} 条还在试验` : ''),
      strength: deriveRootStrength(list.length, usage, overrides[category]),
      createdAt: Math.min(...list.map((p) => p.createdAt)),
    });
  }
  // Natural root geometry supports every category; never silently drop principles.
  roots.sort((a, z) => z.strength - a.strength || a.createdAt - z.createdAt);
  return roots;
}

/* ---------------- 枝条 / 叶花果 ---------------- */

function branchStatusOf(project: Project, doneCount: number): BranchStatus {
  switch (project.status) {
    case 'archived':
      return 'pruned';
    case 'paused':
      return 'dormant';
    case 'completed':
      return 'fruiting';
    default:
      return doneCount > 0 ? 'flowering' : 'growing';
  }
}

/** 金果：已复盘、且写下了实际结果的决策实验；经 action 挂到它所在的项目枝上 */
function projectGoldenFruits(decisions: Decision[], actionsById: Map<number, Action>): Map<number, Fruit[]> {
  const out = new Map<number, Fruit[]>();
  for (const d of decisions) {
    if (d.experimentStatus !== 'reviewed' || !d.actualResult.trim() || !d.actionId) continue;
    const action = actionsById.get(d.actionId);
    const projectId = action?.projectId;
    if (!projectId) continue;
    const list = out.get(projectId) ?? [];
    list.push({
      id: `gf${d.id}`,
      title: d.question,
      description: d.actualResult,
      type: 'golden',
      createdAt: d.updatedAt ?? d.createdAt,
      branchId: branchIdOf(projectId),
    });
    out.set(projectId, list);
  }
  return out;
}

interface ProjectInput {
  projects: Project[];
  actions: Action[];
  decisions: Decision[];
}

function projectBranches({ projects, actions, decisions }: ProjectInput): Branch[] {
  const actionsById = new Map(actions.map((a) => [a.id as number, a]));
  const goldenByProject = projectGoldenFruits(decisions, actionsById);

  // 槽位按创建顺序确定性分配（含休眠/已完成/已剪枝的枝——它们仍在树上可见）
  const ordered = [...projects].sort((a, z) => a.createdAt - z.createdAt || (a.id ?? 0) - (z.id ?? 0));

  return ordered.map((p, index): Branch => {
    const projectId = p.id as number;
    const branchId = branchIdOf(projectId);
    const projectActions = actions.filter((a) => a.projectId === projectId && a.status !== 'abandoned');
    const doneActions = projectActions.filter((a) => a.status === 'done');

    const leaves: Leaf[] = projectActions.map((a) => ({
      id: leafIdOf(a.id as number),
      title: a.title,
      description: a.notes ?? '',
      status: a.status === 'done' ? 'done' : 'todo',
      createdAt: a.createdAt,
      completedAt: a.status === 'done' ? (a.doneAt ?? a.createdAt) : null,
      branchId,
    }));

    const flowers: Flower[] = doneActions.map((a) => ({
      id: `f${a.id}`,
      title: a.title,
      createdAt: a.doneAt ?? a.updatedAt ?? a.createdAt,
      branchId,
      leafId: leafIdOf(a.id as number),
    }));

    const fruits: Fruit[] = [...(goldenByProject.get(projectId) ?? [])];
    if (p.status === 'completed') {
      fruits.unshift({
        id: `pf${projectId}`,
        title: p.title,
        description: p.objective,
        type: 'fruit',
        createdAt: p.updatedAt,
        branchId,
      });
    }

    const lastActivityAt = Math.max(
      p.createdAt,
      p.updatedAt,
      ...projectActions.map((a) => a.doneAt ?? a.createdAt),
    );

    return {
      id: branchId,
      dueAt: p.dueAt,
      name: p.title,
      description: p.objective,
      why: p.why ?? '',
      expectedFruit: p.expectedFruit ?? '',
      status: branchStatusOf(p, doneActions.length),
      progress:
        projectActions.length === 0
          ? 0
          : Math.round((doneActions.length / projectActions.length) * 100),
      createdAt: p.createdAt,
      lastActivityAt,
      // 六槽以内按序认领；超过后挤到冠左槽（与原 nextFreeSlot 占满时的回退一致）
      slotId: BRANCH_SLOTS[index < BRANCH_SLOTS.length ? index : 4]?.id ?? 'left-top',
      leaves,
      flowers,
      fruits,
    };
  });
}

/* ---------------- 入口 ---------------- */

export function projectLifeTree(
  input: ProjectInput & { principles: Principle[]; meta: LifeTreeMeta | null; now: number },
): LifeTreeData {
  const seed: Seed = {
    id: 'seed-main',
    title: input.meta?.seed.title?.trim() || DEFAULT_SEED.title,
    description: input.meta?.seed.description?.trim() || DEFAULT_SEED.description,
    createdAt:
      input.meta?.seed.createdAt ??
      (input.projects.length ? Math.min(...input.projects.map((p) => p.createdAt)) : input.now),
  };

  return {
    version: 1,
    seed,
    roots: projectRoots(input.principles, input.meta?.rootOverrides ?? {}),
    branches: projectBranches(input),
  };
}

/** 仅供 store 保存 meta 时组装；guidebook 为已装订的指导书（未装订时 null） */
export function buildMeta(
  seed: Seed,
  rootOverrides: Record<string, number>,
  guidebook: Guidebook | null = null,
): LifeTreeMeta {
  return {
    seed: { title: seed.title, description: seed.description, createdAt: seed.createdAt },
    rootOverrides,
    guidebook,
  };
}
