import { allActions, allPrinciples, allProjects, getLifeTreeDoc } from './db.ts'
import type { LlmConfig } from './llm.ts'
import { chatOnce } from './llm.ts'
import { bingSearch } from './tools.ts'
import { canStartAction, dueForRecommendation } from '../src/lib/action-eligibility.ts'
import { todayDay } from '../src/lib/project-plan.ts'
import { plannerState } from './plans.ts'

/**
 * 「现在做什么」AI 推荐。
 * mode=db：只依据本机数据库（种子 / 项目 / 待办 / 原则）；
 * mode=web：先必应搜索与种子、项目相关的最新信息，再结合数据库给建议。
 * 纯建议，不写库——前端拿到后由用户确认才加入行动池。
 */

export interface WhatNowBody {
  ai?: Partial<LlmConfig>
  mode?: 'db' | 'web'
  minutes?: number
  energy?: string
  context?: string
}

export interface WhatNowSource {
  title: string
  url: string
}

export interface WhatNowResult {
  mode: 'db' | 'web'
  title: string
  why: string
  minutes: number
  energy: string
  /** 命中已有待办时返回其 id，前端可直接展示「做完了」 */
  existingActionId: number | null
  /** 建议归属的项目 id */
  projectId: number | null
  sources: WhatNowSource[]
}

const ENERGIES = ['低', '中', '高'] as const

interface Snapshot {
  seed: { title: string; description: string } | null
  projects: { id: number; title: string; objective: string; status: string; todoCount: number }[]
  todos: {
    id: number
    title: string
    priority: number
    minutes: number
    energy: string
    context: string
    projectId: number | null
  }[]
  principles: string[]
  recentDone: string[]
}

function takeSnapshot(): Snapshot {
  const actions = allActions()
  const allProjectRows = allProjects()
  const metas = plannerState().metas
  const day = todayDay()
  const projects = allProjectRows
    .filter((p) => p.status === 'active')
    .map((p) => ({
      id: p.id,
      title: p.title,
      objective: p.objective,
      status: p.status,
      todoCount: actions.filter((a) => a.projectId === p.id && a.status === 'todo').length,
    }))

  const todos = actions
    .filter((a) => canStartAction(a,actions,allProjectRows))
    .filter((a) => dueForRecommendation(metas.find(m => m.actionId === a.id)?.task.slots, day))
    .map((a) => ({
      id: a.id,
      title: a.title,
      priority: a.priority,
      minutes: a.minutes,
      energy: a.energy,
      context: a.context,
      projectId: a.projectId,
    }))

  const dayMs = 86_400_000
  const recentDone = actions
    .filter((a) => a.status === 'done' && a.doneAt && Date.now() - a.doneAt < 7 * dayMs)
    .sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
    .slice(0, 8)
    .map((a) => a.title)

  const principles = allPrinciples()
    .filter((p) => p.lifecycleStatus === 'formal')
    .slice(0, 12)
    .map((p) => p.title)

  const doc = getLifeTreeDoc() as
    | { seed?: { title?: string; description?: string } }
    | null
  const seed = doc?.seed?.title
    ? { title: doc.seed.title, description: doc.seed.description ?? '' }
    : null

  return { seed, projects, todos, principles, recentDone }
}

function snapshotText(s: Snapshot): string {
  const lines: string[] = []
  lines.push(s.seed ? `人生种子（长期愿望）：${s.seed.title}${s.seed.description ? `（原因：${s.seed.description}）` : ''}` : '人生种子：还没种下')
  lines.push(
    s.projects.length
      ? '进行中的项目：'
      : '进行中的项目：无',
  )
  for (const p of s.projects.slice(0, 6)) {
    lines.push(`- [${p.id}] ${p.title}（${p.status === 'active' ? '进行中' : '暂停'}，待办 ${p.todoCount}）${p.objective ? `：${p.objective}` : ''}`)
  }
  lines.push(s.todos.length ? `行动池待办 ${s.todos.length} 条：` : '行动池待办：空')
  for (const t of s.todos.slice(0, 20)) {
    lines.push(`- [${t.id}] ${t.title}（优先级${t.priority}，${t.minutes}分钟，精力${t.energy}，场景${t.context}${t.projectId ? `，项目${t.projectId}` : ''}）`)
  }
  if (s.principles.length) lines.push(`原则库：${s.principles.join('、')}`)
  if (s.recentDone.length) lines.push(`近 7 天做完的事：${s.recentDone.join('、')}`)
  return lines.join('\n')
}

const SYSTEM = `你是用户本人的行动参谋，风格像一个清醒、直接、不灌鸡汤的朋友。
任务：根据用户当下的客观状态（可用时间、精力、所在场景）和他的个人数据，只推荐「现在立刻就能开始」的一件事。
要求：
1. 必须塞得进给定的时间与精力：低精力只给机械/轻量动作，高精力才给需要深度思考的动作；场景为「家」时不给只能在公司做的事，反之亦然。
2. 优先从已有待办里挑真正最该做的；如果待办都不合适，可以提出一个与种子/在做项目直接相关的新行动（15 分钟量级、第一步极其具体）。
3. 不要重复他近 7 天刚做完的事；不要给"休息一下/冥想/列清单"这类万金油建议，除非数据表明他确实过载。
4. title 是祈使句动作，20 字以内；why 一到两句话，必须引用他数据里的具体事实（项目名、待办名、种子）。
只输出一个 JSON 对象：{"title":"...","why":"...","minutes":数字,"energy":"低|中|高","existingActionId":数字或null,"projectId":数字或null}，不要 markdown、不要多余解释。`

function clampMinutes(v: unknown, fallback: number): number {
  const n = Math.round(Number(v))
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(480, Math.max(5, n))
}

function normalizeResult(raw: unknown, mode: 'db' | 'web', snap: Snapshot, sources: WhatNowSource[]): WhatNowResult {
  const o = (raw ?? {}) as Record<string, unknown>
  const title = typeof o.title === 'string' ? o.title.trim().slice(0, 40) : ''
  const why = typeof o.why === 'string' ? o.why.trim().slice(0, 200) : ''
  if (!title) throw new Error('AI 没有给出有效建议，请重试')

  const energy = ENERGIES.includes(o.energy as (typeof ENERGIES)[number])
    ? (o.energy as string)
    : '中'

  const existingId = Number(o.existingActionId)
  const existing = Number.isFinite(existingId) ? snap.todos.find((t) => t.id === existingId) : undefined

  const pid = Number(o.projectId)
  const projectId = Number.isFinite(pid) && snap.projects.some((p) => p.id === pid) ? pid : null

  return {
    mode,
    title,
    why: why || '（AI 没说理由，自己判断一下要不要做）',
    minutes: clampMinutes(o.minutes, existing?.minutes ?? 30),
    energy,
    existingActionId: existing?.id ?? null,
    projectId,
    sources,
  }
}

/** 从模型文本里抠 JSON（模型可能包代码块） */
function parseJsonLoose(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)
  const t = (fenced ? fenced[1] : text).trim()
  const a = t.indexOf('{')
  const b = t.lastIndexOf('}')
  if (a === -1 || b <= a) throw new Error('AI 返回的结果无法解析，请重试')
  return JSON.parse(t.slice(a, b + 1))
}

const DICT_HOSTS = ['baike.baidu.com', 'hanyuguoxue.com', 'wenku.baidu.com', 'zdic.net', 'kuku.baidu.com']

/**
 * 必应国内版遇到被降权的词（部分人名/敏感词）时，会退化成只按首字给字典页。
 * 若结果大多是同一首字的字典/百科条目，整批丢弃，避免把垃圾喂给 AI。
 */
function dropDictionaryNoise<T extends { title: string; url: string }>(hits: T[]): T[] {
  if (hits.length < 3) return hits
  const dictLike = hits.filter((h) => {
    try {
      const host = new URL(h.url).host
      return DICT_HOSTS.some((d) => host.endsWith(d))
    } catch {
      return false
    }
  })
  if (dictLike.length / hits.length < 0.6) return hits
  const charCount = new Map<string, number>()
  for (const h of dictLike) {
    const c = [...h.title][0]
    charCount.set(c, (charCount.get(c) ?? 0) + 1)
  }
  const topRatio = Math.max(...charCount.values()) / dictLike.length
  // 整页 SERP 已退化成同一个字的字典解释，整批丢弃（连非字典站点的结果也是噪音）
  return topRatio >= 0.6 ? [] : hits
}

/** 从在做项目与种子推导 1-2 个搜索词：具体项目优先，人格化种子用"怎么做到"句式 */
function searchQueries(s: Snapshot): string[] {
  const qs: string[] = []
  const active = s.projects.find((p) => p.status === 'active')
  if (active) qs.push(`${active.title} ${active.objective || ''} 最新进展 方法`.replace(/\s+/g, ' ').trim())
  if (s.seed) qs.push(`${s.seed.title.replace(/^(一个|像|成为)+/, '')} 真实案例 方法`)
  return qs.slice(0, 2)
}

export async function whatNow(body: WhatNowBody): Promise<WhatNowResult> {
  const ai = body.ai
  if (!ai || !ai.apiKey || !ai.baseURL || !ai.model) {
    throw new Error('尚未配置 AI 接口，请先到「设置」填写 API Key')
  }
  const mode = body.mode === 'web' ? 'web' : 'db'
  const minutes = Number(body.minutes) > 0 ? Number(body.minutes) : 0
  const energy = ENERGIES.includes(body.energy as (typeof ENERGIES)[number])
    ? (body.energy as string)
    : '中'
  const place = body.context === '家' || body.context === '公司' ? body.context : '任意'

  const cfg: LlmConfig = { baseURL: ai.baseURL, apiKey: ai.apiKey, model: ai.model }
  const snap = takeSnapshot()
  const now = new Date()
  const dateLine = `现在是 ${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()} ${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}（周${'日一二三四五六'[now.getDay()]}）。`
  const stateLine = `他现在：有 ${minutes || '不限'} 分钟、精力${energy}、人在${place}。`

  if (mode === 'db') {
    const user = `${dateLine}\n${stateLine}\n以下是他的个人数据：\n${snapshotText(snap)}\n\n请推荐现在做的一件事，严格只输出 JSON。`
    const raw = await chatOnce(cfg, SYSTEM, user)
    return normalizeResult(parseJsonLoose(raw), 'db', snap, [])
  }

  // web 模式：先搜索，再把时效信息连同个人数据一起喂给模型
  const queries = searchQueries(snap)
  if (queries.length === 0) {
    throw new Error('还没有种子或在做的项目，联网推荐找不到方向——先种下一颗种子吧')
  }
  const settled = await Promise.allSettled(queries.map((q) => bingSearch(q)))
  let hits = settled
    .filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof bingSearch>>> => r.status === 'fulfilled')
    .flatMap((r) => r.value)
    .filter((h, i, arr) => arr.findIndex((x) => x.url === h.url) === i)
    .slice(0, 8)
  hits = dropDictionaryNoise(hits)
  if (hits.length === 0) {
    throw new Error('联网搜索没有拿到结果（网络或搜索引擎限制），可以改用「看我的数据」')
  }

  const webLines = hits.map((h, i) => `${i + 1}. ${h.title}\n   ${h.snippet}\n   来源：${h.url}`)
  const systemWeb = `${SYSTEM}\n\n本次你还拿到了刚从互联网搜到的时效信息：推荐的新行动最好能利用其中一条时效信息（例如新工具、新机会、新事件），why 里要点明依据的是哪一条，并在 JSON 里多返回一个 "sources" 字段：[{"title":"...","url":"..."}]，只包含你实际引用的来源（最多 2 条）。`
  const user = `${dateLine}\n${stateLine}\n他的个人数据：\n${snapshotText(snap)}\n\n刚搜到的互联网信息：\n${webLines.join('\n')}\n\n请结合时效信息与他的目标，推荐现在做的一件事，严格只输出 JSON。`
  const raw = await chatOnce(cfg, systemWeb, user)
  const parsed = parseJsonLoose(raw) as Record<string, unknown>
  const rawSources = Array.isArray(parsed.sources) ? parsed.sources : []
  const sources: WhatNowSource[] = rawSources
    .map((x) => {
      const o = x as Record<string, unknown>
      const hit = hits.find((h) => h.url === o.url) ?? hits.find((h) => h.title === o.title)
      return hit ? { title: hit.title, url: hit.url } : null
    })
    .filter((x): x is WhatNowSource => !!x)
    .slice(0, 2)
  return normalizeResult(parsed, 'web', snap, sources)
}
