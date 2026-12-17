/**
 * 人生大树 —— 核心数据模型
 * 所有视觉元素都由这份数据推导，SVG 坐标统一在 treeLayout.ts 管理。
 */

/** 分枝（人生领域 / 长期项目）的生命周期 */
export type BranchStatus =
  | 'growing' // 生长中
  | 'flowering' // 花期中（已有完成的行动）
  | 'fruiting' // 结果期（已结出果实）
  | 'stagnant' // 长期停滞
  | 'dormant' // 休眠（主动搁置）
  | 'pruned'; // 已剪枝（放弃）

export type LeafStatus = 'todo' | 'done';

export type FruitType = 'fruit' | 'golden';

/** 根系类型：支撑人生的底层系统 */
export type RootType =
  | '价值观'
  | '核心能力'
  | '身体'
  | '知识'
  | '习惯'
  | '财务'
  | '关系'
  | '环境'
  | '长期资产';

export interface Seed {
  id: string;
  title: string;
  description: string;
  createdAt: number;
}

export interface RootNode {
  id: string;
  name: string;
  type: RootType;
  description: string;
  /** 0 - 100，越强的根在图上越粗 */
  strength: number;
  createdAt: number;
}

export interface Leaf {
  id: string;
  title: string;
  description: string;
  status: LeafStatus;
  createdAt: number;
  completedAt: number | null;
  branchId: string;
}

export interface Flower {
  id: string;
  title: string;
  createdAt: number;
  branchId: string;
  /** 由哪片叶子绽放而来 */
  leafId?: string;
}

export interface Fruit {
  id: string;
  title: string;
  description: string;
  type: FruitType;
  createdAt: number;
  branchId: string;
}

export interface Branch {
  id: string;
  /** Preserve the project deadline when editing tree metadata or completing a project. */
  dueAt?: number;
  name: string;
  description: string;
  /** 为什么我要做它 */
  why: string;
  /** 希望最终结出什么果实 */
  expectedFruit: string;
  status: BranchStatus;
  /** 0 - 100 */
  progress: number;
  createdAt: number;
  lastActivityAt: number;
  /** 绑定的布局槽位 id，见 treeLayout.ts */
  slotId: string;
  leaves: Leaf[];
  flowers: Flower[];
  fruits: Fruit[];
}

export interface LifeTreeData {
  version: number;
  seed: Seed;
  roots: RootNode[];
  branches: Branch[];
}

/** 指导书第五节：AI 建议的「头三根分枝」方向，采纳后仅用于预填建枝弹窗 */
export interface GuidebookBranchTip {
  name: string;
  description: string;
  /** 为什么种它 */
  why: string;
  /** 期待的果实 */
  expectedFruit: string;
  /** 第一片叶：15 分钟可开始的第一步 */
  firstLeaf: string;
}

/**
 * 树苗种植指导书：种下/改种种子后由 AI 生成、用户「装订」后随 meta 落库。
 * source=template 是未配置 AI 或 AI 失败时的通用兜底版（branchTips 为空、用 questions 引导）。
 */
export interface Guidebook {
  generatedAt: number;
  source: 'ai' | 'template';
  /** 生成时对应的种子标题快照，用于回看时提示「种子已改名」 */
  seedTitle: string;
  /** ① 拟人化品种名 */
  species: string;
  /** ① 品种鉴定 */
  identity: string;
  /** ② 土壤与根系 */
  soil: string;
  /** ③ 浇水日历（多句以 \n 分隔） */
  watering: string;
  /** ④ 花期与枯兆（多句以 \n 分隔） */
  bloom: string;
  /** ⑤ 建议的头三根分枝（template 版为空数组） */
  branchTips: GuidebookBranchTip[];
  /** 兜底版的「找枝三问」 */
  questions: string[];
}

/**
 * 落库的轻量附属信息（life_tree 单行表）。
 * 树本体（枝/叶/花/果/根）全部由 projects / actions / principles / decisions 投影，
 * 这里只存库里没有对应物的三样：种子（人生方向）、根系扎实度的手动校准、已装订的种植指导书。
 */
export interface LifeTreeMeta {
  seed: {
    title: string;
    description: string;
    createdAt?: number;
  };
  /** key = principles.category（根系按原则分类分组） */
  rootOverrides?: Record<string, number>;
  /** 已装订的种植指导书；从未装订时为 null/缺省 */
  guidebook?: Guidebook | null;
}

/** 分枝在当前时间点的视觉状态（由 idleDays + status 推导） */
export type VisualState = 'healthy' | 'thirsty' | 'wilting' | 'stagnant' | 'dead';

export interface BranchStats {
  totalLeaves: number;
  doneLeaves: number;
  flowers: number;
  fruits: number;
  goldenFruits: number;
}

export interface TreeStats {
  branches: number;
  flowers: number;
  fruits: number;
  roots: number;
}

/** AI 催芽建议 */
export interface AISuggestion {
  id: string;
  kind: 'stagnant' | 'no-fruit' | 'seed-align' | 'prune' | 'new-branch';
  branchId?: string;
  title: string;
  body: string;
  actionLabel: string;
  /** 点击行动按钮后要创建的叶子（如果有） */
  proposedLeaf?: { branchId: string; title: string };
  /** 种新枝类建议：点击后预填建枝弹窗 */
  prefill?: {
    name: string;
    description: string;
    why: string;
    expectedFruit: string;
    firstLeaf: string;
  };
  /** 标记来源：本地规则还是真 AI（用于分区展示） */
  source?: 'rules' | 'ai';
}
