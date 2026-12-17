import type { LifeTreeData } from './types';
import { DAY_MS } from './treeUtils';

/** 首次打开时的示例花园，之后一切以 localStorage 为准 */
export function buildSeedData(now: number = Date.now()): LifeTreeData {
  const daysAgo = (n: number) => now - n * DAY_MS;

  return {
    version: 1,
    seed: {
      id: 'seed-main',
      title: '成为自由且清醒的创作者',
      description: '靠创造价值生活，按自己的节奏生长，对重要的事保持诚实。',
      createdAt: daysAgo(120),
    },
    roots: [
      { id: 'root-body', name: '身体', type: '身体', description: '精力与长期运动的底子', strength: 58, createdAt: daysAgo(120) },
      { id: 'root-writing', name: '写作', type: '核心能力', description: '把想清楚的东西写清楚', strength: 72, createdAt: daysAgo(120) },
      { id: 'root-reading', name: '阅读', type: '知识', description: '持续输入高质量信息', strength: 66, createdAt: daysAgo(118) },
      { id: 'root-ai', name: 'AI 能力', type: '核心能力', description: '用 AI 放大创造杠杆', strength: 80, createdAt: daysAgo(100) },
      { id: 'root-think', name: '独立思考', type: '价值观', description: '可逆快定，不可逆慢定', strength: 70, createdAt: daysAgo(110) },
      { id: 'root-cash', name: '现金流', type: '财务', description: '自由的缓冲垫', strength: 48, createdAt: daysAgo(90) },
      { id: 'root-longterm', name: '长期主义', type: '长期资产', description: '做时间的朋友', strength: 64, createdAt: daysAgo(88) },
      { id: 'root-relation', name: '关系', type: '关系', description: '重要的人，当面沟通', strength: 55, createdAt: daysAgo(80) },
      { id: 'root-sleep', name: '睡眠', type: '习惯', description: '深夜不决策的底气', strength: 61, createdAt: daysAgo(70) },
    ],
    branches: [
      {
        id: 'branch-create',
        name: '创作',
        description: '持续公开发表作品，积累自己的作品库与读者。',
        why: '创作是我整理思考、与世界连接的方式，也是自由职业的根基。',
        expectedFruit: '一本属于自己的书 / 一个持续生长的专栏',
        status: 'flowering',
        progress: 55,
        createdAt: daysAgo(110),
        lastActivityAt: daysAgo(2),
        slotId: 'left-top',
        leaves: [
          { id: 'l-1', title: '写文章', description: '每周一篇公开发表', status: 'done', createdAt: daysAgo(100), completedAt: daysAgo(96), branchId: 'branch-create' },
          { id: 'l-2', title: '记录灵感', description: '随时捕捉念头', status: 'done', createdAt: daysAgo(96), completedAt: daysAgo(80), branchId: 'branch-create' },
          { id: 'l-3', title: '学习叙事', description: '拆解好故事的结构', status: 'done', createdAt: daysAgo(80), completedAt: daysAgo(60), branchId: 'branch-create' },
          { id: 'l-4', title: '写下一篇文章的 3 个标题', description: '', status: 'todo', createdAt: daysAgo(2), completedAt: null, branchId: 'branch-create' },
          { id: 'l-5', title: '整理本周素材卡片', description: '', status: 'todo', createdAt: daysAgo(2), completedAt: null, branchId: 'branch-create' },
        ],
        flowers: [
          { id: 'f-1', title: '完成 20 篇文章', createdAt: daysAgo(10), branchId: 'branch-create', leafId: 'l-1' },
          { id: 'f-2', title: '灵感库破 200 条', createdAt: daysAgo(24), branchId: 'branch-create', leafId: 'l-2' },
          { id: 'f-3', title: '讲清一个复杂概念', createdAt: daysAgo(40), branchId: 'branch-create', leafId: 'l-3' },
        ],
        fruits: [],
      },
      {
        id: 'branch-ai',
        name: 'AI 产品',
        description: '做出真正有人愿意用、愿意付费的 AI 产品。',
        why: '这是能力杠杆最大的方向，也是通向自由职业的最短路径。',
        expectedFruit: '第一个有真实付费用户的产品',
        status: 'fruiting',
        progress: 70,
        createdAt: daysAgo(90),
        lastActivityAt: daysAgo(1),
        slotId: 'right-top',
        leaves: [
          { id: 'l-6', title: '用户访谈', description: '聊 10 位真实用户', status: 'done', createdAt: daysAgo(88), completedAt: daysAgo(60), branchId: 'branch-ai' },
          { id: 'l-7', title: '原型设计', description: '可点击的核心流程', status: 'done', createdAt: daysAgo(60), completedAt: daysAgo(40), branchId: 'branch-ai' },
          { id: 'l-8', title: '测试需求', description: '小规模验证付费意愿', status: 'done', createdAt: daysAgo(40), completedAt: daysAgo(20), branchId: 'branch-ai' },
          { id: 'l-9', title: '打磨 onboarding', description: '', status: 'todo', createdAt: daysAgo(1), completedAt: null, branchId: 'branch-ai' },
        ],
        flowers: [
          { id: 'f-4', title: '完成 10 场用户访谈', createdAt: daysAgo(60), branchId: 'branch-ai', leafId: 'l-6' },
          { id: 'f-5', title: '原型跑通核心闭环', createdAt: daysAgo(40), branchId: 'branch-ai', leafId: 'l-7' },
        ],
        fruits: [
          { id: 'fruit-1', title: '第一个可使用 Demo', description: '朋友愿意天天打开的版本', type: 'fruit', createdAt: daysAgo(15), branchId: 'branch-ai' },
          { id: 'fruit-2', title: '第一个真实用户付费', description: '¥9 订阅，验证了有人愿意为它付钱', type: 'golden', createdAt: daysAgo(6), branchId: 'branch-ai' },
        ],
      },
      {
        id: 'branch-health',
        name: '健康',
        description: '每周三次力量训练，守住精力的基本盘。',
        why: '身体是所有枝条共同的根。',
        expectedFruit: '完成一次半程马拉松',
        status: 'stagnant',
        progress: 30,
        createdAt: daysAgo(70),
        lastActivityAt: daysAgo(18),
        slotId: 'left-mid',
        leaves: [
          { id: 'l-10', title: '每周三次力量训练', description: '', status: 'todo', createdAt: daysAgo(18), completedAt: null, branchId: 'branch-health' },
          { id: 'l-11', title: '跑前动态拉伸', description: '', status: 'done', createdAt: daysAgo(50), completedAt: daysAgo(48), branchId: 'branch-health' },
        ],
        flowers: [{ id: 'f-6', title: '连续训练 3 周', createdAt: daysAgo(30), branchId: 'branch-health', leafId: 'l-11' }],
        fruits: [],
      },
      {
        id: 'branch-old',
        name: '旧项目',
        description: '曾经的尝试，现在主动放下。枯枝保留，也是生长的一部分。',
        why: '承认精力有限，把水留给正在生长的枝条。',
        expectedFruit: '',
        status: 'dormant',
        progress: 15,
        createdAt: daysAgo(150),
        lastActivityAt: daysAgo(95),
        slotId: 'right-mid',
        leaves: [],
        flowers: [],
        fruits: [],
      },
    ],
  };
}
