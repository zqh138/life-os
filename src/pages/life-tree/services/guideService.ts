import { aiChatJson, isAiConfigured } from '../../../ai';
import type { Principle } from '../../../db';
import type { Branch, Guidebook, GuidebookBranchTip } from '../lib/types';

/**
 * 树苗种植指导书生成服务。
 * 走与总控对话相同的 /api/llm 通道（用户在设置页配置的 OpenAI 兼容接口）。
 * 未配置 Key、网络/模型任何失败 → 同步降级为内置通用模板，仪式永不落空。
 * 只生成只读内容；分枝建议的采纳（写入 projects）由用户在 UI 上手动确认。
 */

export interface GuideInput {
  seed: { title: string; description: string };
  /** 原则库（archived 除外由调用方/模型自行忽略，这里全量给） */
  principles: Principle[];
  branches: Branch[];
}

const SYSTEM_PROMPT = `你是「人生大树」里的园丁先知。用户刚种下一颗人生种子，你要为它手写一份《树苗种植指导书》。

【最高原则】整卷书的主角是「种子」本身——用户写下的人生愿望，以及他选择这个愿望的原因。每一节都必须紧扣这个愿望和原因：
- 品种鉴定要回答：这个愿望本质上在追求什么、它要求一个人活成什么样子、他给出的原因里藏着怎样的动机
- 土壤与根系要回答：他已有的原则如何支撑这个愿望、哪些原则会拖后腿、还缺什么样的根
- 浇水日历要给出服务于「实现这个愿望」的节奏，而不是通用时间管理
- 花期与枯兆要描述这个愿望特有的进展信号，以及「看起来在努力、其实已偏离这个愿望」的跑偏信号
- 分枝建议必须是通向这个愿望的三根枝条，why 字段要显式回答它和愿望/原因的关系
原则库只是判断他「站在什么土壤上」的素材，永远是配角：禁止整段只谈原则而不回扣愿望，禁止让任何一节读起来像原则库的读后感。若用户一条原则都没有，土壤节就告诉他：为了这个愿望，先去沉淀哪几类原则。

严格只输出一个 JSON 对象，不要 markdown、不要代码块、不要任何解释。字段：
- species: 拟人化的树品种名，4-10 个字，要呼应种子愿望的方向（示例气质：崖边松、月下桂、沙中胡杨）
- identity: 品种鉴定，2-4 句，必须先接住愿望与原因，再说清这棵树的特质、习性、它终将长成的样子
- soil: 土壤与根系，2-4 句，从原则出发但必须落回到「这些土壤如何滋养/阻碍他的愿望」
- watering: 浇水日历，恰好 3 个短句、用 \\n 分隔：多久为这个愿望复盘一次 / 每周最低几片叶子（最小行动量，要具体到与愿望相关的动作类型）/ 什么时候去「决策台」施肥
- bloom: 花期与枯兆，恰好 3 个短句、用 \\n 分隔：这个愿望第一个现实进展的花期预期 / 两个跑偏或枯枝预警信号
- branchTips: 恰好 3 个对象，字段：name(≤12字的分枝/项目名)、description(一句话)、why(它如何通向这个愿望、如何回应他写下的原因)、expectedFruit(做成那天具体是什么)、firstLeaf(15 分钟就能开始的第一步)
语气温厚、具体、像经验丰富的园丁，禁止鸡汤空话、禁止"加油/相信自己/你一定可以"，不要逐字复述用户原话。
已经在长的分枝是既成事实，不要在 branchTips 里重复建议同名方向。`;

const STATUS_LABEL: Record<Branch['status'], string> = {
  growing: '生长中',
  flowering: '花期中',
  fruiting: '已结果',
  stagnant: '停滞',
  dormant: '休眠',
  pruned: '已剪枝',
};

function buildUserPrompt({ seed, principles, branches }: GuideInput): string {
  const lines: string[] = [];
  // 愿望与原因是全书的锚点，放在最前并显式标注权重
  lines.push('【人生愿望 · 整卷书必须围绕它来写】');
  lines.push(`愿望：${seed.title}`);
  lines.push(
    seed.description.trim()
      ? `他选择这个愿望的原因：${seed.description.trim()}（这是他亲手写下的动机，全书必须回应它）`
      : '他没有补充原因（不要编造原因，从愿望本身推导他的处境）。',
  );
  lines.push('');

  const alivePrinciples = principles.filter((p) => p.lifecycleStatus !== 'archived');
  lines.push(
    alivePrinciples.length
      ? '【他的土壤：已有原则（仅作素材，用来判断这些原则如何服务或阻碍上面的愿望）】'
      : '【他还没有写下任何原则——土壤尚空，土壤节要告诉他：为了上面的愿望，先去沉淀哪类原则】',
  );
  for (const p of alivePrinciples.slice(0, 12)) {
    const action = p.actionText?.trim();
    lines.push(`- 【${p.category}】${p.title}${action ? ` → 遇到情况时：${action}` : ''}`);
  }

  const alive = branches.filter((b) => b.status !== 'pruned');
  lines.push(alive.length ? '\n【已经在长的分枝（既成事实，勿重复建议）】' : '\n【树上还没有任何分枝】');
  for (const b of alive.slice(0, 6)) {
    const done = b.leaves.filter((l) => l.status === 'done').length;
    lines.push(`- ${b.name}（${STATUS_LABEL[b.status]}，行动 ${done}/${b.leaves.length}）`);
  }
  return lines.join('\n');
}

const clamp = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function normalizeTips(raw: unknown): GuidebookBranchTip[] {
  if (!Array.isArray(raw)) return [];
  const tips: GuidebookBranchTip[] = [];
  for (const item of raw.slice(0, 3)) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    const name = clamp(t.name, 20);
    if (!name) continue;
    tips.push({
      name,
      description: clamp(t.description, 140),
      why: clamp(t.why, 180),
      expectedFruit: clamp(t.expectedFruit, 120),
      firstLeaf: clamp(t.firstLeaf, 120),
    });
  }
  return tips;
}

/** 内置通用模板：未配置 AI 或 AI 失败时的兜底，第五节不编造项目，给「找枝三问」 */
function templateGuidebook({ seed, principles }: GuideInput): Guidebook {
  const alive = principles.filter((p) => p.lifecycleStatus !== 'archived');
  const wish = seed.title;
  const soil = alive.length
    ? `你的原则库里已经躺着 ${alive.length} 条原则，它们是这棵树最初的土壤——但土壤的意义是供养「${wish}」这颗种子，而不是自成风景。接下来一个月，刻意在为这个愿望做的 3 个具体决定里调用它们：哪条让你离它更近，哪条只是听起来漂亮，答案会长出根来。`
    : `为了「${wish}」，现在掀开土层，下面还是空的。先别指望枝繁叶茂：去「原则库」写下 3-5 条「要实现这个愿望，我必须遵守什么」的原则，它们是为这颗种子服务的第一批根。根扎得越早，日后风越大，树越稳。`;
  return {
    generatedAt: Date.now(),
    source: 'template',
    seedTitle: seed.title,
    species: '一颗等待命名的种子',
    identity: `「${wish}」——此刻它还埋在自己的土里。所有树苗在被命名之前看起来都差不多，区别只在于：有人天天为它浇水，有人等着它自己长大。这份通用指南先陪它度过最容易烂根的头三个月；接上你自己的 AI 后，会得到一份围绕你的愿望与处境的专属鉴定。`,
    soil,
    watering:
      `每周日晚上打开「每周复盘」，只问一句：这一周我为「${wish}」浇了几次水\n每周至少完成 3 片与这个愿望直接相关的叶子，15 分钟的小事也算一片，连续比强度重要\n遇到会改变路线的分叉选择，先去「决策台」施肥，别凭心情随手剪枝`,
    bloom:
      '头一个月不要期待果实，能稳定冒出朝愿望方向的新叶，就是最好的花期\n连续 7 天很忙却没有一片叶子服务于这颗种子，是最早的跑偏信号\n叶子越长越多却迟迟没有果实，说明该剪掉只长叶、不靠近愿望的方向了',
    branchTips: [],
    questions: [
      `三个月内做成哪一件事，「${wish}」这颗种子就算真正发了芽？`,
      '现在拖着不做的哪件事，会让这颗种子烂在土里？',
      '有没有一根枝，你明知该剪却一直舍不得？',
    ],
  };
}

/** 生成指导书：AI 个性化优先，任何不可用都返回模板（不抛错给 UI） */
export async function generateGuidebook(input: GuideInput): Promise<Guidebook> {
  if (!isAiConfigured()) return templateGuidebook(input);
  try {
    const raw = await aiChatJson<Record<string, unknown>>(SYSTEM_PROMPT, buildUserPrompt(input));
    const species = clamp(raw.species, 40);
    const identity = clamp(raw.identity, 700);
    if (!species || !identity) throw new Error('AI 返回缺少品种鉴定');
    return {
      generatedAt: Date.now(),
      source: 'ai',
      seedTitle: input.seed.title,
      species,
      identity,
      soil: clamp(raw.soil, 700),
      watering: clamp(raw.watering, 500),
      bloom: clamp(raw.bloom, 500),
      branchTips: normalizeTips(raw.branchTips),
      questions: [],
    };
  } catch (e) {
    console.warn('种植指导书 AI 生成失败，降级为通用模板：', e);
    return templateGuidebook(input);
  }
}
