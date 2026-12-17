import {
  allActions,
  allCheckIns,
  allDecisions,
  allPrinciples,
  completeAction,
  findTodoActions,
  insertAction,
  insertDecision,
  insertPrinciple,
  updateDecisionExperiment,
  updatePrinciple,
  upsertCheckin,
  type ActionRow,
  type CheckInRow,
} from './db.ts'
import { decisionPrinciples } from '../src/lib/decision-policy.ts'

/**
 * 工具层。形状对齐 MCP：name + description + JSON Schema。
 * write: true 的工具会改库，agent 层先挂审批闸门，用户批准后才执行 run()。
 */

export interface Panel {
  kind: 'metrics' | 'bar' | 'line' | 'list'
  title: string
  items?: { label: string; value: string; hint?: string }[]
  xLabels?: string[]
  values?: number[]
  series?: { name: string; values: number[] }[]
  unit?: string
  rows?: { title: string; sub?: string; tag?: string }[]
}

export interface ToolResult {
  /** 给 LLM 看的紧凑数据 */
  data: unknown
  /** 给右栏可视化看的数据 */
  panel?: Panel
  /** 一行摘要，显示在对话流里 */
  summary: string
}

export interface Tool {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  /** 写操作标记：执行前需用户批准 */
  write?: boolean
  /** 写操作的审批卡片文案（执行前展示，不得有副作用） */
  describe?: (args: Record<string, unknown>) => string
  /** 联网工具允许异步，本地工具保持同步 */
  run: (args: Record<string, unknown>) => ToolResult | Promise<ToolResult>
}

/* ---------- 日期工具 ---------- */

function dayStr(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function pad(n: number) {
  return String(n).padStart(2, '0')
}
function today(): string {
  return dayStr(Date.now())
}
function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const t = new Date(y, m - 1, d)
  t.setDate(t.getDate() + delta)
  return dayStr(t.getTime())
}

/** 生成 [from, to] 之间连续的日期序列，缺数据的天补 0 */
function dayRange(from: string, to: string): string[] {
  const out: string[] = []
  let cur = from
  let guard = 0
  while (cur <= to && guard++ < 400) {
    out.push(cur)
    cur = shiftDay(cur, 1)
  }
  return out
}

function lastNDays(n: number): string[] {
  const t = today()
  return dayRange(shiftDay(t, -(n - 1)), t)
}

/* ---------- 统计辅助 ---------- */

function completionRate(actions: ActionRow[], from: string, to: string) {
  const inRange = actions.filter((a) => {
    const d = dayStr(a.createdAt)
    return d >= from && d <= to
  })
  const done = inRange.filter((a) => a.status === 'done')
  return {
    total: inRange.length,
    done: done.length,
    rate: inRange.length ? Math.round((done.length / inRange.length) * 100) : 0,
  }
}

function moodSeries(checkins: CheckInRow[], days: string[]) {
  const map = new Map(checkins.map((c) => [c.day, c]))
  return {
    mood: days.map((d) => map.get(d)?.mood ?? 0),
    energy: days.map((d) => map.get(d)?.energy ?? 0),
  }
}

function streak(checkins: CheckInRow[]): number {
  const set = new Set(checkins.map((c) => c.day))
  let cur = today()
  if (!set.has(cur)) cur = shiftDay(cur, -1)
  let n = 0
  while (set.has(cur) && n < 400) {
    n++
    cur = shiftDay(cur, -1)
  }
  return n
}

/* ---------- 工具定义 ---------- */

/** 按标题找原则（排除已归档）：先精确，再包含匹配。返回候选供工具层消歧 */
function findPrinciples(title: string) {
  const all = allPrinciples().filter((p) => p.lifecycleStatus !== 'archived')
  const exact = all.filter((p) => p.title === title)
  if (exact.length > 0) return exact
  return all.filter((p) => p.title.includes(title) || title.includes(p.title))
}

export const TOOLS: Tool[] = [
  {
    name: 'today_summary',
    description:
      '今日概览。返回今天的待办行动、今天已完成的行动、今日打卡（心情/能量）、连续打卡天数、今日新增决策数。当用户问「我今天怎么样 / 今天该做什么 / 今天状态如何」时使用。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => {
      const t = today()
      const actions = allActions()
      const checkins = allCheckIns()
      const decisions = allDecisions(50)

      const todo = actions.filter((a) => a.status === 'todo')
      const doneToday = actions.filter((a) => a.doneAt && dayStr(a.doneAt) === t)
      const checkin = checkins.find((c) => c.day === t) ?? null
      const decisionsToday = decisions.filter((d) => dayStr(d.createdAt) === t)
      const st = streak(checkins)

      const highPriority = todo.filter((a) => a.priority === 3).length

      return {
        data: {
          day: t,
          todoCount: todo.length,
          highPriorityTodo: highPriority,
          doneTodayCount: doneToday.length,
          doneToday: doneToday.map((a) => a.title).slice(0, 10),
          checkin: checkin ? { mood: checkin.mood, energy: checkin.energy, note: checkin.note } : null,
          streak: st,
          decisionsToday: decisionsToday.length,
          topTodo: todo
            .slice(0, 8)
            .map((a) => ({ title: a.title, priority: a.priority, minutes: a.minutes, energy: a.energy })),
        },
        panel: {
          kind: 'metrics',
          title: `今日概览 · ${t}`,
          items: [
            { label: '待办', value: String(todo.length), hint: `其中高优先 ${highPriority}` },
            { label: '今日完成', value: String(doneToday.length) },
            {
              label: '今日打卡',
              value: checkin ? `心情 ${checkin.mood} / 精力 ${checkin.energy}` : '未打卡',
              hint: checkin ? undefined : '今天还没记录',
            },
            { label: '连续打卡', value: `${st} 天` },
          ],
        },
        summary: `今天待办 ${todo.length} 项，已完成 ${doneToday.length} 项${checkin ? `，打卡心情 ${checkin.mood}` : '，尚未打卡'}`,
      }
    },
  },

  {
    name: 'list_actions',
    description:
      '列出行动池里的行动，可按状态筛选。当用户问「我有哪些待办 / 还有什么没做 / 有哪些高优先的事」时使用。',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['todo', 'done', 'all'], description: '默认 todo' },
        limit: { type: 'number', description: '最多返回多少条，默认 20' },
      },
      additionalProperties: false,
    },
    run: (args) => {
      const status = (args.status as string) ?? 'todo'
      const limit = Math.min(Number(args.limit) || 20, 100)
      const all = allActions()
      const filtered = (status === 'all' ? all : all.filter((a) => a.status === status)).slice(0, limit)
      const todoAll = all.filter((a) => a.status === 'todo')
      const minutes = todoAll.reduce((s, a) => s + a.minutes, 0)

      return {
        data: {
          status,
          count: filtered.length,
          items: filtered.map((a) => ({
            title: a.title,
            priority: a.priority,
            minutes: a.minutes,
            energy: a.energy,
            context: a.context,
            status: a.status,
          })),
        },
        panel: {
          kind: status === 'done' ? 'list' : 'bar',
          title: status === 'done' ? '已完成的行动' : '待办行动 · 按优先级',
          xLabels:
            status === 'done'
              ? undefined
              : filtered.slice(0, 10).map((a) => a.title.slice(0, 12)),
          values: status === 'done' ? undefined : filtered.slice(0, 10).map((a) => a.priority),
          unit: status === 'done' ? undefined : '优先级',
          rows:
            status === 'done'
              ? filtered.map((a) => ({
                  title: a.title,
                  sub: `${a.minutes} 分钟 · ${a.energy}精力 · ${a.context}`,
                  tag: a.doneAt ? dayStr(a.doneAt) : '',
                }))
              : undefined,
        },
        summary: `${status === 'todo' ? '待办' : status === 'done' ? '已完成' : '全部'}行动 ${filtered.length} 条${
          status === 'todo' ? `，预估总计 ${minutes} 分钟` : ''
        }`,
      }
    },
  },

  {
    name: 'list_decisions',
    description:
      '查看历史决策记录（问题、结论、理由、AI 建议）。当用户问「我以前怎么决定类似的事 / 我最近的决策 / 复盘」时使用。',
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          description: '按类别筛选：消费 / 工作 / 人际 / 健康 / 学习 / 通用，不填为全部',
        },
        limit: { type: 'number', description: '默认 10' },
      },
      additionalProperties: false,
    },
    run: (args) => {
      const category = args.category as string | undefined
      const limit = Math.min(Number(args.limit) || 10, 50)
      let list = allDecisions(200)
      if (category) list = list.filter((d) => d.category === category)
      const sliced = list.slice(0, limit)
      const 做 = list.filter((d) => d.conclusion === '做').length
      const 不做 = list.length - 做

      const byCat = new Map<string, number>()
      for (const d of list) byCat.set(d.category, (byCat.get(d.category) ?? 0) + 1)

      return {
        data: {
          total: list.length,
          items: sliced.map((d) => ({
            question: d.question,
            category: d.category,
            conclusion: d.conclusion,
            reason: d.reason,
            at: dayStr(d.createdAt),
          })),
        },
        panel: {
          kind: 'bar',
          title: `决策分布 · 共 ${list.length} 次`,
          xLabels: [...byCat.keys()],
          values: [...byCat.values()],
          unit: '次数',
        },
        summary: `共 ${list.length} 条决策记录（做 ${做} / 不做 ${不做}）`,
      }
    },
  },

  {
    name: 'list_principles',
    description:
      '检索我的原则库，可按类别或关键词过滤。当用户遇到犹豫的事、需要「按原则办事」，或问「我有哪些原则」时使用。',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', description: '消费 / 工作 / 人际 / 健康 / 学习 / 通用' },
        q: { type: 'string', description: '关键词，在标题与备注里模糊匹配' },
      },
      additionalProperties: false,
    },
    run: (args) => {
      const category = args.category as string | undefined
      const q = typeof args.q === 'string' ? args.q.trim() : ''
      let list = decisionPrinciples(allPrinciples())
      if (category) list = list.filter((p) => p.category === category)
      if (q) list = list.filter((p) => p.title.includes(q) || (p.note ?? '').includes(q))
      const sliced = list.slice(0, 15)

      return {
        data: {
          count: list.length,
          items: sliced.map((p) => ({ id:p.id,title: p.title, category: p.category, note: p.note, lifecycleStatus:p.lifecycleStatus })),
        },
        panel: {
          kind: 'list',
          title: `匹配原则 ${list.length} 条`,
          rows: sliced.map((p) => ({ title: p.title, tag: p.category })),
        },
        summary: `匹配到 ${list.length} 条原则`,
      }
    },
  },

  {
    name: 'range_stats',
    description:
      '统计一段时间的状态趋势：心情/精力曲线、行动完成率、决策数量、打卡天数。当用户问「最近怎么样 / 这周状态 / 我有没有变好 / 趋势」时使用。',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'number', description: '回溯天数，默认 14，最大 180' },
      },
      additionalProperties: false,
    },
    run: (args) => {
      const n = Math.min(Math.max(Number(args.days) || 14, 1), 180)
      const days = lastNDays(n)
      const from = days[0]
      const to = days[days.length - 1]

      const checkins = allCheckIns()
      const actions = allActions()
      const decisions = allDecisions(500)

      const { mood, energy } = moodSeries(checkins, days)
      const rate = completionRate(actions, from, to)
      const decisionsInRange = decisions.filter((d) => {
        const d2 = dayStr(d.createdAt)
        return d2 >= from && d2 <= to
      })
      const checkinDays = days.filter((d) => mood[days.indexOf(d)] > 0).length

      const avg = (arr: number[]) => {
        const v = arr.filter((x) => x > 0)
        return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : 0
      }

      return {
        data: {
          from,
          to,
          days: n,
          avgMood: avg(mood),
          avgEnergy: avg(energy),
          checkinDays,
          actions: rate,
          decisions: decisionsInRange.length,
          moodSeries: mood,
          energySeries: energy,
          labels: days,
        },
        panel: {
          kind: 'line',
          title: `近 ${n} 天状态趋势`,
          xLabels: days.map((d) => d.slice(5)),
          series: [
            { name: '心情', values: mood },
            { name: '精力', values: energy },
          ],
        },
        summary: `近 ${n} 天：打卡 ${checkinDays} 天，平均心情 ${avg(mood)}，行动完成率 ${rate.rate}%，决策 ${decisionsInRange.length} 次`,
      }
    },
  },

  {
    name: 'list_experiments',
    description:
      '查看实验闭环：原则实验（草稿/实验中，含复盘日与是否到期）和决策实验（假设、预期、实际结果、状态）。当用户问「有什么实验在跑 / 什么该复盘了 / 实验进展如何」时使用。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => {
      const now = Date.now()
      const principles = allPrinciples()
        .filter((p) => p.lifecycleStatus === 'draft' || p.lifecycleStatus === 'experiment')
        .map((p) => ({
          kind: '原则' as const,
          title: p.title,
          status: p.lifecycleStatus,
          reviewDay: p.reviewDueAt ? dayStr(p.reviewDueAt) : null,
          due: p.reviewDueAt != null && p.reviewDueAt < now,
        }))
      const decisions = allDecisions(100)
        .filter((d) => d.experimentStatus !== 'none')
        .map((d) => ({
          kind: '决策' as const,
          question: d.question,
          status: d.experimentStatus,
          hypothesis: d.hypothesis,
          expectedResult: d.expectedResult,
          actualResult: d.actualResult,
          reviewDay: d.reviewDueAt ? dayStr(d.reviewDueAt) : null,
          due: d.reviewDueAt != null && d.reviewDueAt < now && d.experimentStatus !== 'reviewed',
        }))
      const dueCount = [...principles, ...decisions].filter((x) => x.due).length

      return {
        data: { principles, decisions, dueCount },
        panel: {
          kind: 'list',
          title: `实验 ${principles.length + decisions.length} 项 · ${dueCount} 项待复盘`,
          rows: [
            ...principles.map((p) => ({
              title: p.title,
              sub: p.reviewDay ? `复盘日 ${p.reviewDay}${p.due ? '（已到期）' : ''}` : '未设复盘日',
              tag: p.status === 'experiment' ? '原则实验' : '原则草稿',
            })),
            ...decisions.map((d) => ({
              title: d.question.slice(0, 40),
              sub:
                d.status === 'reviewed'
                  ? `已复盘：${(d.actualResult || '（未填结果）').slice(0, 60)}`
                  : `${d.hypothesis.slice(0, 60) || '（未写假设）'}${d.reviewDay ? ` · ${d.reviewDay}${d.due ? ' 已到期' : ''}` : ''}`,
              tag: d.status === 'reviewed' ? '决策已复盘' : d.due ? '决策实验·到期' : '决策实验',
            })),
          ],
        },
        summary: `原则实验 ${principles.length} 项，决策实验 ${decisions.length} 项，其中 ${dueCount} 项已到复盘日`,
      }
    },
  },
]

/* ---------- 写工具（审批闸门后执行） ---------- */

const CATEGORIES = ['消费', '工作', '人际', '健康', '学习', '通用']

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(v))
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' && v.trim() ? v.trim() : fallback
}

/** 写完重新跑一个只读工具，拿到新鲜面板与数据 */
function freshPanel(tool: string, args: Record<string, unknown>): ToolResult {
  const t = TOOL_MAP.get(tool)
  if (!t) throw new Error(`内部错误：缺少工具 ${tool}`)
  const r = t.run(args)
  // TOOL_MAP 里只有本地同步工具；web_search 不挂在这里，运行时不会走到异步分支
  if (r instanceof Promise) throw new Error(`内部错误：${tool} 不应是异步工具`)
  return r
}

const WRITE_TOOLS: Tool[] = [
  {
    name: 'checkin_today',
    write: true,
    description:
      '给今天打卡（心情/精力 1-5 分 + 可选备注），当天重复打卡会覆盖。当用户提到今天的心情、精力、状态分数，或说「帮我打卡」时使用。',
    inputSchema: {
      type: 'object',
      properties: {
        mood: { type: 'number', description: '心情 1-5' },
        energy: { type: 'number', description: '精力 1-5' },
        note: { type: 'string', description: '一句话备注，可省' },
      },
      required: ['mood', 'energy'],
      additionalProperties: false,
    },
    describe: (a) =>
      `打卡今天：心情 ${clampInt(a.mood, 1, 5, 3)} / 精力 ${clampInt(a.energy, 1, 5, 3)}${str(a.note) ? `，备注「${str(a.note)}」` : ''}`,
    run: (a) => {
      const mood = clampInt(a.mood, 1, 5, 3)
      const energy = clampInt(a.energy, 1, 5, 3)
      upsertCheckin(today(), mood, energy, str(a.note) || null)
      const fresh = freshPanel('today_summary', {})
      return { ...fresh, summary: `已打卡：心情 ${mood} / 精力 ${energy}` }
    },
  },

  {
    name: 'add_action',
    write: true,
    description:
      '往行动池新增一条待办。当用户说「提醒我 / 我要做 / 加一件事 / 之后打算」等表达未来行动时使用。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '行动标题，尽量短' },
        priority: { type: 'number', description: '优先级 1-3，3 最高，默认 1' },
        minutes: { type: 'number', description: '预估分钟数，默认 30' },
        energy: { type: 'string', enum: ['低', '中', '高'], description: '所需精力，默认 中' },
        context: { type: 'string', description: '场景，如 家 / 公司 / 任意，默认 任意' },
      },
      required: ['title'],
      additionalProperties: false,
    },
    describe: (a) =>
      `新增行动「${str(a.title, '（未命名）')}」：优先级 ${clampInt(a.priority, 1, 3, 1)}，约 ${clampInt(a.minutes, 5, 480, 30)} 分钟`,
    run: (a) => {
      const title = str(a.title)
      if (!title) throw new Error('行动标题不能为空')
      insertAction({
        title,
        priority: clampInt(a.priority, 1, 3, 1),
        minutes: clampInt(a.minutes, 5, 480, 30),
        energy: ['低', '中', '高'].includes(str(a.energy)) ? str(a.energy) : '中',
        context: str(a.context, '任意'),
      })
      const fresh = freshPanel('list_actions', { status: 'todo' })
      return { ...fresh, summary: `已新增行动「${title}」` }
    },
  },

  {
    name: 'complete_action',
    write: true,
    description:
      '把一条待办行动标记为完成，按标题模糊匹配。当用户说「我做完了 / 搞定了 / 完成了某件事」时使用。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '行动标题或其中几个关键词' },
      },
      required: ['title'],
      additionalProperties: false,
    },
    describe: (a) => {
      const hits = findTodoActions(str(a.title))
      if (hits.length === 1) return `完成行动「${hits[0].title}」`
      return `完成行动「${str(a.title)}」（待匹配）`
    },
    run: (a) => {
      const q = str(a.title)
      const hits = findTodoActions(q)
      if (hits.length === 0) {
        const todos = allActions()
          .filter((x) => x.status === 'todo')
          .slice(0, 10)
          .map((x) => x.title)
        throw new Error(`没有找到标题包含「${q}」的待办。当前待办：${todos.join('、') || '（空）'}`)
      }
      if (hits.length > 1) {
        throw new Error(`「${q}」匹配到 ${hits.length} 条待办：${hits.map((h) => h.title).join('、')}。请说得更具体一点。`)
      }
      completeAction(hits[0].id)
      const fresh = freshPanel('list_actions', { status: 'todo' })
      return { ...fresh, summary: `已完成「${hits[0].title}」` }
    },
  },

  {
    name: 'add_principle',
    write: true,
    description:
      '往原则库新增一条原则。当用户说「以后我要 / 我的原则是 / 记住这条规则」等沉淀处事规则时使用。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '原则一句话，尽量短' },
        category: { type: 'string', enum: CATEGORIES, description: '默认 通用' },
        note: { type: 'string', description: '补充说明，可省' },
      },
      required: ['title'],
      additionalProperties: false,
    },
    describe: (a) => `新增原则「${str(a.title, '（未命名）')}」（${str(a.category, '通用')}）`,
    run: (a) => {
      const title = str(a.title)
      if (!title) throw new Error('原则标题不能为空')
      insertPrinciple({
        title,
        category: CATEGORIES.includes(str(a.category)) ? str(a.category) : '通用',
        note: str(a.note) || null,
      })
      const fresh = freshPanel('list_principles', {})
      return { ...fresh, summary: `已收录原则「${title}」` }
    },
  },

  {
    name: 'add_decision',
    write: true,
    description:
      '记录一条已经想清楚的决策。当用户说「我决定了 / 就这么定了 / 我选某方案」并给出结论时使用；还在纠结时不要用它。',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: '决策的问题' },
        category: { type: 'string', enum: CATEGORIES, description: '默认 通用' },
        conclusion: { type: 'string', enum: ['做', '不做'], description: '结论' },
        reason: { type: 'string', description: '理由一句话' },
      },
      required: ['question', 'conclusion'],
      additionalProperties: false,
    },
    describe: (a) => `记录决策「${str(a.question, '（未命名）')}」→ ${str(a.conclusion, '做')}`,
    run: (a) => {
      const question = str(a.question)
      if (!question) throw new Error('决策问题不能为空')
      insertDecision({
        question,
        category: CATEGORIES.includes(str(a.category)) ? str(a.category) : '通用',
        conclusion: str(a.conclusion) === '不做' ? '不做' : '做',
        reason: str(a.reason),
        aiAdvice: null,
      })
      const fresh = freshPanel('list_decisions', {})
      return { ...fresh, summary: `已记录决策「${question}」` }
    },
  },

  {
    name: 'review_principle',
    write: true,
    description:
      '对一条原则做复盘处置：formal 转正式（之后可被决策引用）、archive 归档、extend 顺延复盘日 7 天。当用户说「这条原则转正 / 把某原则归档 / 实验还没看出效果，顺延一周」时使用。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '原则标题或关键词' },
        decision: { type: 'string', enum: ['formal', 'archive', 'extend'], description: '处置方式' },
      },
      required: ['title', 'decision'],
      additionalProperties: false,
    },
    describe: (a) => {
      const hits = findPrinciples(str(a.title))
      const label = a.decision === 'formal' ? '转为正式' : a.decision === 'archive' ? '归档' : '顺延复盘 7 天'
      if (hits.length === 1) return `原则「${hits[0].title}」${label}`
      return `原则「${str(a.title)}」${label}（待匹配）`
    },
    run: (a) => {
      const q = str(a.title)
      const hits = findPrinciples(q)
      if (hits.length === 0) {
        throw new Error(`没有找到标题包含「${q}」的原则`)
      }
      if (hits.length > 1) {
        throw new Error(`「${q}」匹配到 ${hits.length} 条原则：${hits.map((h) => h.title).join('、')}。请说得更具体一点。`)
      }
      const p = hits[0]
      const decision = str(a.decision)
      // 整行回写：除处置目标外，其余字段保持用户原样
      updatePrinciple({
        id: p.id,
        title: p.title,
        category: p.category,
        note: p.note,
        triggerText: p.triggerText,
        actionText: p.actionText,
        boundaryText: p.boundaryText,
        evidenceText: p.evidenceText,
        successCriteria: p.successCriteria,
        lifecycleStatus:
          decision === 'formal' ? 'formal' : decision === 'archive' ? 'archived' : p.lifecycleStatus,
        reviewDueAt: decision === 'extend' ? Date.now() + 7 * 86_400_000 : null,
        aiConclusion: p.aiConclusion,
      })
      const fresh = freshPanel('list_principles', {})
      const label = decision === 'formal' ? '已转为正式' : decision === 'archive' ? '已归档' : '复盘已顺延 7 天'
      return { ...fresh, summary: `原则「${p.title}」${label}` }
    },
  },

  {
    name: 'record_experiment_result',
    write: true,
    description:
      '给一条进行中的决策实验记录实际结果并结束复盘（状态→已复盘）。当用户说「实验结果出来了 / 记录一下实验结果 / 复盘那个决定」并给出结果时使用；还没执行的实验不要用。',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: '决策问题或其中关键词' },
        actualResult: { type: 'string', description: '实际结果：照假设执行后真实发生了什么' },
      },
      required: ['question', 'actualResult'],
      additionalProperties: false,
    },
    describe: (a) => `给决策「${str(a.question, '（未命名）')}」记录实验结果：「${str(a.actualResult).slice(0, 60)}」`,
    run: (a) => {
      const q = str(a.question)
      const actualResult = str(a.actualResult)
      if (!actualResult) throw new Error('实际结果不能为空')
      const hits = allDecisions(100)
        .filter((d) => d.experimentStatus === 'experiment' || d.experimentStatus === 'draft')
        .filter((d) => d.question === q || d.question.includes(q) || q.includes(d.question))
      if (hits.length === 0) {
        throw new Error(`没有找到问题包含「${q}」的进行中实验`)
      }
      if (hits.length > 1) {
        throw new Error(`「${q}」匹配到 ${hits.length} 个实验：${hits.map((h) => h.question).join('、')}。请说得更具体一点。`)
      }
      const d = hits[0]
      // 假设/预期/复盘日/关联行动保持原样回写，只填实际结果并关闭实验
      updateDecisionExperiment({
        id: d.id,
        experimentStatus: 'reviewed',
        hypothesis: d.hypothesis,
        expectedResult: d.expectedResult,
        actualResult,
        reviewDueAt: d.reviewDueAt,
        aiConclusion: d.aiConclusion,
        actionId: d.actionId,
      })
      return {
        data: { ok: true, question: d.question, actualResult },
        summary: `已记录实验结果：「${d.question}」复盘完成`,
      }
    },
  },
]

TOOLS.push(...WRITE_TOOLS)

export const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]))

/* ---------- 联网搜索（仅当用户在对话中显式开启时挂载） ---------- */

interface SearchHit {
  title: string
  url: string
  snippet: string
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&(?:ensp|emsp|thinsp|nbsp);/g, ' ')
    .replace(/&(?:middot|bull);/g, '·')
    .replace(/&(?:mdash|ndash);/g, '—')
    .replace(/&(?:hellip);/g, '…')
    .replace(/&(?:ldquo|rdquo);/g, '"')
    .replace(/&(?:lsquo|rsquo);/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
}

function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
}

/** 必应会把部分结果包成 /ck/a?...&u=a1<base64url>，还原出真实地址 */
function realUrl(raw: string): string {
  const u = /[?&]u=a1([^&]+)/.exec(raw)
  if (!u) return raw
  try {
    const b64 = u[1].replace(/-/g, '+').replace(/_/g, '/')
    return Buffer.from(b64, 'base64').toString('utf8')
  } catch {
    return raw
  }
}

/** 解析必应搜索结果页（cn.bing.com 在国内可直连，DDG 不通），零依赖、够用就好 */
function parseBing(html: string, limit: number): SearchHit[] {
  const hits: SearchHit[] = []
  for (const part of html.split(/<li class="b_algo"/).slice(1)) {
    if (hits.length >= limit) break
    const block = part.slice(0, 6000)
    const h2 = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(block)
    const a = h2 && /<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(h2[1])
    if (!a) continue
    const url = decodeEntities(a[1])
    const title = stripTags(a[2])
    if (!title || !/^https?:\/\//.test(url)) continue
    const p = /<p[^>]*>([\s\S]*?)<\/p>/.exec(block)
    hits.push({ url: realUrl(url), title, snippet: p ? stripTags(p[1]) : '' })
  }
  return hits
}

export async function bingSearch(q: string): Promise<SearchHit[]> {
  const res = await fetch(`https://cn.bing.com/search?q=${encodeURIComponent(q)}`, {
    headers: {
      // 不带 UA 会被必应当成爬虫给空页
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'zh-CN,zh;q=0.9',
    },
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`搜索服务返回 HTTP ${res.status}`)
  return parseBing(await res.text(), 5)
}

export const WEB_SEARCH_TOOL: Tool = {
  name: 'web_search',
  description:
    '联网搜索互联网公开信息（必应）。当问题需要最新资讯、外部资料、新闻，或用户明确要求「联网 / 搜索 / 查一下」时使用。与用户个人数据无关，不会读取本地库。',
  inputSchema: {
    type: 'object',
    properties: {
      q: { type: 'string', description: '搜索关键词，用用户的语言，尽量具体' },
    },
    required: ['q'],
    additionalProperties: false,
  },
  run: async (args) => {
    const q = typeof args.q === 'string' ? args.q.trim() : ''
    if (!q) throw new Error('搜索关键词不能为空')
    const hits = await bingSearch(q)
    const host = (u: string) => {
      try {
        return new URL(u).host.replace(/^www\./, '')
      } catch {
        return ''
      }
    }
    return {
      data: {
        query: q,
        count: hits.length,
        results: hits,
        note: '来自互联网公开搜索结果，未必准确，回答时注明来源并与用户的个人数据区分开。',
      },
      panel: {
        kind: 'list',
        title: `联网搜索 · ${q.length > 18 ? q.slice(0, 18) + '…' : q}`,
        rows: hits.map((h) => ({
          title: h.title,
          sub: h.snippet.slice(0, 90),
          tag: host(h.url),
        })),
      },
      summary: hits.length > 0 ? `搜索「${q}」得到 ${hits.length} 条结果` : `搜索「${q}」没有找到结果`,
    }
  },
}

export function toolSchemas(includeSearch = false) {
  const list = includeSearch ? [...TOOLS, WEB_SEARCH_TOOL] : TOOLS
  return list.map((t) => ({
    type: 'function' as const,
    function: { name: t.name, description: t.description, parameters: t.inputSchema },
  }))
}
