import type { AISuggestion, LifeTreeData, Branch } from '../lib/types';
import { calculateIdleDays, branchStats } from '../lib/treeUtils';
import { uid } from '../lib/treeUtils';
import { aiChatJson, isAiConfigured } from '../../../ai';

/**
 * AI 催芽 —— 第一版为本地规则 mock。
 * 将来接 OpenAI：保持同名导出与入参/出参形状，替换函数体即可。
 */

const TINY_ACTIONS: Record<string, string> = {
  创作: '写下下一篇文章的 3 个标题',
  'AI 产品': '给一位用户发一条 15 分钟的访谈邀请',
  健康: '换上跑鞋，出门慢走 15 分钟',
};

function tinyAction(branchName: string): string {
  return TINY_ACTIONS[branchName] ?? `从「${branchName}」挑一件 30 分钟内能收尾的事，今天做完它`;
}

export async function generateSuggestions(data: LifeTreeData): Promise<AISuggestion[]> {
  // 模拟思考时间，让面板有真实的呼吸感（接真实 API 时删除）
  await new Promise((r) => setTimeout(r, 650));

  const now = Date.now();
  const alive = data.branches.filter((b) => b.status !== 'pruned' && b.status !== 'dormant');
  const out: AISuggestion[] = [];

  // ⓪ 一根活枝都没有：种子需要第一根枝，直接引导种枝（剪过枝与从未种枝措辞不同）
  if (alive.length === 0) {
    const prunedCount = data.branches.filter((b) => b.status === 'pruned').length;
    out.push({
      id: uid('sug'),
      kind: 'new-branch',
      title: prunedCount > 0 ? '旧枝剪完了，种子还在土里' : '种子刚埋下，还缺第一根枝',
      body:
        prunedCount > 0
          ? `你试过 ${prunedCount} 根枝，又亲手剪掉了——剪枝不是失败，是替「${data.seed.title}」腾出阳光。现在问自己：为了这个种子，下一根最该长出来的枝是什么？先种上，哪怕很小。`
          : `光有种子长不成树。为「${data.seed.title}」种下第一根枝：一个本周就能开始、具体到能浇水的小方向。枝不用完美，长出来再修剪。`,
      actionLabel: '＋ 种一根新枝',
    });
    return out;
  }

  // ① 停滞最久的枝条：只给一个最小行动
  const resting = alive
    .map((b) => ({ b, idle: calculateIdleDays(b.lastActivityAt, now) }))
    .filter((x) => x.idle >= 7)
    .sort((a, z) => z.idle - a.idle)[0];

  if (resting) {
    const title =
      resting.idle >= 14
        ? `「${resting.b.name}」已经休息 ${resting.idle} 天了`
        : `「${resting.b.name}」有 ${resting.idle} 天没浇水`;
    out.push({
      id: uid('sug'),
      kind: 'stagnant',
      branchId: resting.b.id,
      title,
      body: `别给自己加压。今天只做一个 15 分钟的行动就好：「${tinyAction(resting.b.name)}」。`,
      actionLabel: '＋ 变成一片叶子',
      proposedLeaf: { branchId: resting.b.id, title: tinyAction(resting.b.name) },
    });
  }

  // ② 投入很多叶子、却还没有结果
  const leafy = alive
    .map((b) => ({ b, s: branchStats(b) }))
    .filter((x) => x.s.totalLeaves >= 4 && x.b.fruits.length === 0)
    .sort((a, z) => z.s.totalLeaves - a.s.totalLeaves)[0];

  if (leafy && out.length < 3) {
    const defineFruit = `写下：「${leafy.b.name}」第一件能被别人使用 / 看见的成果是什么`;
    out.push({
      id: uid('sug'),
      kind: 'no-fruit',
      branchId: leafy.b.id,
      title: `「${leafy.b.name}」已经长出 ${leafy.s.totalLeaves} 片叶子`,
      body: `它很茂盛，但还没有结出果实。这周值得想清楚：第一件能被别人使用 / 看见的成果是什么？先把它写成一片叶子挂上去，枝叶才有方向。`,
      actionLabel: '＋ 把成果写成一片叶子',
      proposedLeaf: { branchId: leafy.b.id, title: defineFruit },
    });
  }

  // ③ 花太稀疏：叶子不少、完成率却很低，催一件本周能收尾的小事
  const already = new Set(out.map((s) => s.branchId));
  const sparseFlower = alive
    .map((b) => ({ b, s: branchStats(b) }))
    .filter((x) => x.s.totalLeaves >= 4 && x.s.doneLeaves <= 2 && !already.has(x.b.id))
    .sort((a, z) => z.s.totalLeaves - a.s.totalLeaves)[0];

  if (sparseFlower && out.length < 3) {
    const leaf = tinyAction(sparseFlower.b.name);
    out.push({
      id: uid('sug'),
      kind: 'stagnant',
      branchId: sparseFlower.b.id,
      title: `「${sparseFlower.b.name}」${sparseFlower.s.totalLeaves} 片叶子，只开了 ${sparseFlower.s.doneLeaves} 朵花`,
      body: '挂上去的事不少，真正做完的不多。与其再开一片新叶，不如先挑一件最小的，让它在这周开花。',
      actionLabel: '＋ 变成一片叶子',
      proposedLeaf: { branchId: sparseFlower.b.id, title: leaf },
    });
  }

  // ④ 种子之问：建议还不足时，对投入最多的枝追问它与种子的关系
  // （允许与前面同枝——“成果是什么”和“如何通向种子”是两个不同的好问题）
  const leafiest = alive
    .map((b) => ({ b, s: branchStats(b) }))
    .filter((x) => x.s.totalLeaves >= 1)
    .sort((a, z) => z.s.totalLeaves - a.s.totalLeaves)[0];

  if (leafiest && out.length < 3) {
    const answer = `写下：「${leafiest.b.name}」如何把我带向「${data.seed.title}」`;
    out.push({
      id: uid('sug'),
      kind: 'seed-align',
      branchId: leafiest.b.id,
      title: `「${leafiest.b.name}」在怎样通向「${data.seed.title}」？`,
      body: '这根枝你投入最多。它是种子的踏脚石、平行的愿望，还是顺手养成的惯性？一句话写下来，以后浇水会更笃定。',
      actionLabel: '＋ 把这个问题挂到枝上',
      proposedLeaf: { branchId: leafiest.b.id, title: answer },
    });
  }

  // ③（旧）种子一致性：所有枝都停滞时提醒方向
  const allResting = alive.length > 0 && alive.every((b) => calculateIdleDays(b.lastActivityAt, now) >= 10);
  if (allResting && out.length < 3) {
    out.push({
      id: uid('sug'),
      kind: 'seed-align',
      title: `种子在等你：${data.seed.title}`,
      body: '最近所有枝条都很安静。不用逼自己，挑最想浇的那一根，给它一片最小的叶子就好。',
      actionLabel: '知道了',
    });
  }

  // 兜底：什么问题都没有时，给一句正反馈
  if (out.length === 0) {
    out.push({
      id: uid('sug'),
      kind: 'seed-align',
      title: '整棵树都在好好生长',
      body: '没有停滞的枝条，也没有只长叶不结果的方向。继续按自己的节奏来就好。',
      actionLabel: '谢谢小树 🌱',
    });
  }

  return out.slice(0, 3).map((s) => ({ ...s, source: 'rules' as const }));
}

/* ================= 真 AI 园丁：基于整棵树的个性化深度建议 ================= */

const AI_SYSTEM = `你是用户本人的园丁顾问，说话像一个清醒、直接、不灌鸡汤的朋友，中文口语化。
你能看到他这棵「人生树」的全部状态：埋下的种子（长期愿望与原因）、根系（他信奉的原则）、每一根枝条（在做的方向、为什么做、期望的果实、叶子/花朵/果实数量与最近动静）。
你的任务：给出 3 条「现在就值得做」的建议，每条都必须引用他树里的具体事实（枝条名、种子、原则），禁止空话和通用建议。
3 条建议的动作类型按下面顺序各给一条（树的状态不适合某条时，用 note 代替）：
1. leaf：针对某根现有枝条，给一个 30 分钟内能完成、第一步极其具体的动作（不是"想想"，是真能做的事）。
2. branch 或 leaf：如果他缺少一根明显通向种子的枝，给一根新枝的完整设想（名字要短、为什么种、期望果实、第一片叶）；枝已经够多时，改为给最该剪/该施肥的枝一个动作。
3. note：一个尖锐但善意的问题或提醒（例如他在逃避果实、某根枝其实和种子无关、根系原则与行为矛盾）。

只输出 JSON：{"suggestions":[{"action":"leaf|branch|note","kind":"stagnant|no-fruit|seed-align|new-branch","title":"20字内","body":"一到两句话，引用具体事实","branchName":"动作挂到哪根枝（leaf 必填，名字必须与给出的枝条完全一致）","leafTitle":"叶子标题（leaf 必填，祈使句20字内）","branch":{"name":"","why":"","expectedFruit":"","firstLeaf":"","description":"可选，一句话"} }]}
不要 markdown，不要多余解释。`;

function treeDigest(data: LifeTreeData): string {
  const now = Date.now();
  const lines: string[] = [];
  lines.push(`种子（长期愿望）：${data.seed.title}`);
  if (data.seed.description) lines.push(`他种下它的原因：${data.seed.description}`);
  const roots = data.roots.filter((r) => r.strength > 0);
  if (roots.length) {
    lines.push(`根系（信奉的原则，按强度）：${roots
      .sort((a, b) => b.strength - a.strength)
      .map((r) => `${r.name}(${r.strength})`)
      .join('、')}`);
  }
  const alive = data.branches.filter((b) => b.status !== 'pruned' && b.status !== 'dormant');
  lines.push(alive.length ? `活着的枝条 ${alive.length} 根：` : '活着的枝条：无');
  for (const b of alive.slice(0, 8)) {
    const s = branchStats(b);
    const idle = calculateIdleDays(b.lastActivityAt, now);
    lines.push(
      `- 「${b.name}」状态=${b.status}，叶${s.totalLeaves}/花${s.doneLeaves}/果${s.fruits}，${idle}天没动静` +
        `${b.why ? `；为什么做：${b.why}` : ''}${b.expectedFruit ? `；期望果实：${b.expectedFruit}` : ''}`,
    );
  }
  const pruned = data.branches.filter((b) => b.status === 'pruned');
  if (pruned.length) lines.push(`已剪掉的枝：${pruned.map((b) => b.name).join('、')}`);
  return lines.join('\n');
}

function trunc(v: unknown, n: number): string {
  return typeof v === 'string' ? v.trim().slice(0, n) : '';
}

interface RawAiSuggestion {
  action?: string
  kind?: string
  title?: string
  body?: string
  branchName?: string
  leafTitle?: string
  branch?: {
    name?: string
    why?: string
    expectedFruit?: string
    firstLeaf?: string
    description?: string
  }
}

/** 真 AI 深度催芽；未配置 Key 或调用失败时抛错，由 UI 引导（不做模板兜底，避免与本地规则重复） */
export async function generateAiSuggestions(data: LifeTreeData): Promise<AISuggestion[]> {
  if (!isAiConfigured()) throw new Error('not-configured');
  const parsed = await aiChatJson<{ suggestions?: RawAiSuggestion[] }>(
    AI_SYSTEM,
    `这是他的树：\n${treeDigest(data)}\n\n请给出 3 条建议，严格只输出 JSON。`,
  );
  const rawList = Array.isArray(parsed.suggestions) ? parsed.suggestions.slice(0, 3) : [];
  if (rawList.length === 0) throw new Error('AI 没有返回有效建议，重试一次试试');

  const findBranch = (name: string): Branch | undefined =>
    data.branches.find((b) => b.name.trim() === name.trim() && b.status !== 'pruned' && b.status !== 'dormant');

  const out: AISuggestion[] = [];
  for (const raw of rawList) {
    const title = trunc(raw.title, 40);
    const body = trunc(raw.body, 220);
    if (!title) continue;
    const kind = (['stagnant', 'no-fruit', 'seed-align', 'new-branch'].includes(raw.kind ?? '')
      ? raw.kind
      : 'seed-align') as AISuggestion['kind'];
    const base: AISuggestion = { id: uid('aisug'), kind, title, body: body || '（AI 没展开说，自己判断一下）', actionLabel: '知道了', source: 'ai' };

    if (raw.action === 'leaf' && raw.branchName && raw.leafTitle) {
      const branch = findBranch(raw.branchName);
      if (branch) {
        base.proposedLeaf = { branchId: branch.id, title: trunc(raw.leafTitle, 40) || `为「${branch.name}」做一件 30 分钟的小事` };
        base.branchId = branch.id;
        base.actionLabel = '＋ 挂到这根枝上';
      }
    } else if (raw.action === 'branch' && raw.branch?.name) {
      const b = raw.branch;
      base.kind = 'new-branch';
      base.actionLabel = '＋ 种这根新枝';
      base.prefill = {
        name: trunc(b.name, 20),
        description: trunc(b.description, 120),
        why: trunc(b.why, 160),
        expectedFruit: trunc(b.expectedFruit, 120),
        firstLeaf: trunc(b.firstLeaf, 60),
      };
      if (!base.prefill.name || !base.prefill.firstLeaf) continue;
    }
    out.push(base);
  }
  if (out.length === 0) throw new Error('AI 给的建议都没法落地，重试一次试试');
  return out;
}
