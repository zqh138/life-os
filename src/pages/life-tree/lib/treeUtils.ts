import type { Branch, BranchStats, LifeTreeData, TreeStats, VisualState } from './types';

export const DAY_MS = 24 * 60 * 60 * 1000;

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function calculateIdleDays(lastActivityAt: number, now: number = Date.now()): number {
  return Math.max(0, Math.floor((now - lastActivityAt) / DAY_MS));
}

/**
 * 分枝的视觉状态：
 * 已剪枝 / 休眠 → dead；长期停滞 → stagnant；
 * 14 天 → 明显发蔫（橄榄黄）；7 天 → 轻微泛黄；否则健康。
 */
export function getBranchVisualState(branch: Branch, now: number = Date.now()): VisualState {
  if (branch.status === 'pruned' || branch.status === 'dormant') return 'dead';
  const idle = calculateIdleDays(branch.lastActivityAt, now);
  if (idle >= 30 || branch.status === 'stagnant') return 'stagnant';
  if (idle >= 14) return 'wilting';
  if (idle >= 7) return 'thirsty';
  return 'healthy';
}

export function branchStats(branch: Branch): BranchStats {
  const totalLeaves = branch.leaves.length;
  const doneLeaves = branch.leaves.filter((l) => l.status === 'done').length;
  return {
    totalLeaves,
    doneLeaves,
    flowers: branch.flowers.length,
    fruits: branch.fruits.filter((f) => f.type === 'fruit').length,
    goldenFruits: branch.fruits.filter((f) => f.type === 'golden').length,
  };
}

export function calculateStats(data: LifeTreeData): TreeStats {
  return {
    branches: data.branches.filter((b) => b.status !== 'pruned').length,
    flowers: data.branches.reduce((n, b) => n + b.flowers.length, 0),
    fruits: data.branches.reduce((n, b) => n + b.fruits.length, 0),
    roots: data.roots.length,
  };
}

/** 完成行动后自动推进进度与花期/果期状态（果期由果实决定，不回退） */
export function deriveStatus(branch: Branch): Branch['status'] {
  if (branch.status === 'pruned' || branch.status === 'dormant') return branch.status;
  if (branch.fruits.length > 0) return 'fruiting';
  if (branch.flowers.length > 0) return 'flowering';
  return 'growing';
}

export function progressOf(branch: Branch): number {
  if (branch.leaves.length === 0) return 0;
  return Math.round((branch.leaves.filter((l) => l.status === 'done').length / branch.leaves.length) * 100);
}

export function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
}

export function shortDate(ts: number): string {
  return new Date(ts).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

/** 植物语言的停滞文案，避免"逾期 / 失败 / 落后" */
export function idleWhisper(idleDays: number): string {
  if (idleDays >= 30) return `这根枝条已经休息 ${idleDays} 天，也许给它一点水，或者，把它剪掉`;
  if (idleDays >= 14) return `这根枝条已经休息 ${idleDays} 天，也许可以给它一点水`;
  if (idleDays >= 7) return `这根枝条休息 ${idleDays} 天了`;
  return '';
}
