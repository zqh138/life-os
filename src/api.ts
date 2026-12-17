import { useEffect, useState } from 'react'
import type { AiConfig } from './ai'
import type {
  Action,
  Attachment,
  Category,
  CheckIn,
  Decision,
  MbtiRecommendation,
  MbtiSelfReport,
  MbtiSnapshot,
  Principle,
  PrincipleException,
  Project,
  WeightedItem,
  ZodiacPortrait,
} from './db'
import type { LifeTreeMeta } from './pages/life-tree/lib/types'
import { emptyPlanner, type PlannerState } from './lib/project-plan'

/**
 * 本机 Node 服务的客户端。
 * 开发时经 Vite 代理（/api → 127.0.0.1:8787），所以这里始终用相对路径。
 * 所有页面以服务器 SQLite 为唯一数据源；浏览器 IndexedDB 只用于一次性迁入。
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

export type AgentEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool'; name: string; args: unknown; summary: string; ok: boolean; panel?: Panel; callId?:string }
  | { type: 'confirm'; id: string; name: string; summary: string; callId:string }
  | { type: 'confirm-result'; id: string; approved: boolean }
  | { type: 'assistant'; text: string; panels: Panel[] }
  | { type: 'error'; message: string }
  | { type: 'done' }

export interface ServerCounts {
  principles: number
  decisions: number
  projects: number
  actions: number
  actionsTodo: number
  checkins: number
  messages: number
}

export async function serverHealth(): Promise<{ ok: boolean; dbPath: string; counts: ServerCounts }> {
  const res = await fetch('/api/health')
  if (!res.ok) throw new Error(`服务返回 HTTP ${res.status}`)
  return res.json()
}

/* ---------- 全量状态：页面唯一数据源 ---------- */

export interface ServerState {
  principles: Principle[]
  decisions: Decision[]
  projects: Project[]
  actions: Action[]
  principleExceptions: PrincipleException[]
  attachments: Attachment[]
  checkins: CheckIn[]
  portraits: ZodiacPortrait[]
  mbtiSnapshots: MbtiSnapshot[]
  mbtiSelfReports: MbtiSelfReport[]
  /** 人生大树附属信息（种子 + 根系校准）；树本体由 projects/actions 等投影 */
  lifeTree: LifeTreeMeta | null
  planner: PlannerState
  counts: ServerCounts
}

/** 服务端行的 null 在客户端类型里是 undefined，统一转掉 */
function mapState(raw: {
  principles: (Omit<Principle, 'note' | 'reviewDueAt' | 'updatedAt' | 'id'> & { id: number; note: string | null; reviewDueAt: number | null; updatedAt: number | null })[]
  decisions: (Omit<Decision, 'aiAdvice' | 'reviewDueAt' | 'actionId' | 'updatedAt' | 'id'> & { id: number; aiAdvice: string | null; reviewDueAt: number | null; actionId: number | null; updatedAt: number | null })[]
  projects?: (Omit<Project, 'dueAt' | 'id'> & { id: number; dueAt: number | null })[]
  actions: (Omit<Action, 'doneAt' | 'projectId' | 'parentId' | 'dueAt' | 'updatedAt' | 'id'> & { id: number; doneAt: number | null; projectId: number | null; parentId: number | null; dueAt: number | null; updatedAt: number | null })[]
  principleExceptions?: PrincipleException[]
  attachments?: Attachment[]
  checkins: (Omit<CheckIn, 'note'> & { note: string | null })[]
  portraits?: ZodiacPortrait[]
  mbtiSnapshots?: MbtiSnapshot[]
  mbtiSelfReports?: MbtiSelfReport[]
  lifeTree?: LifeTreeMeta | null
  planner?: PlannerState
  counts: ServerCounts
}): ServerState {
  return {
    principles: raw.principles.map((p) => ({ ...p, note: p.note ?? undefined, reviewDueAt: p.reviewDueAt ?? undefined, updatedAt: p.updatedAt ?? undefined })),
    decisions: raw.decisions.map((d) => ({ ...d, aiAdvice: d.aiAdvice ?? undefined, reviewDueAt: d.reviewDueAt ?? undefined, actionId: d.actionId ?? undefined, updatedAt: d.updatedAt ?? undefined })),
    projects: (raw.projects ?? []).map((p) => ({ ...p, dueAt: p.dueAt ?? undefined })),
    actions: raw.actions.map((a) => ({ ...a, doneAt: a.doneAt ?? undefined, projectId: a.projectId ?? undefined, parentId: a.parentId ?? undefined, dueAt: a.dueAt ?? undefined, updatedAt: a.updatedAt ?? undefined })),
    principleExceptions: raw.principleExceptions ?? [],
    attachments: raw.attachments ?? [],
    checkins: raw.checkins.map((c) => ({ ...c, note: c.note ?? undefined })),
    portraits: raw.portraits ?? [],
    mbtiSnapshots: raw.mbtiSnapshots ?? [],
    mbtiSelfReports: raw.mbtiSelfReports ?? [],
    lifeTree: raw.lifeTree ?? null,
    planner: raw.planner ?? emptyPlanner,
    counts: raw.counts,
  }
}

let cache: ServerState | null = null
let inflight: Promise<ServerState> | null = null
const listeners = new Set<(s: ServerState) => void>()

export async function planRequest<T>(operation: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(95000)
  const res = await fetch(`/api/plans/${operation}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `计划服务返回HTTP ${res.status}`)
  await refreshState()
  return data as T
}

/** 拉取全量状态并广播给所有页面。并发调用共享同一个请求。 */
export async function refreshState(): Promise<ServerState> {
  if (!inflight) {
    inflight = (async () => {
      const res = await fetch('/api/state')
      if (!res.ok) throw new Error(`读取系统库失败（HTTP ${res.status}）`)
      return mapState(await res.json())
    })().finally(() => {
      inflight = null
    })
  }
  const s = await inflight
  cache = s
  for (const l of listeners) l(s)
  return s
}

/** 页面取数 hook：挂载即读缓存/拉新，任何写操作后自动全页面刷新 */
export function useServerState(): ServerState | null {
  const [s, setS] = useState<ServerState | null>(cache)
  useEffect(() => {
    const l = (ns: ServerState) => setS(ns)
    listeners.add(l)
    setS(cache)
    if (!cache && !inflight) refreshState().catch(() => {})
    return () => {
      listeners.delete(l)
    }
  }, [])
  return s
}

/* ---------- 页面写操作 ---------- */

export type WriteOp =
  | {
      kind: 'principle.add'
      title: string
      category?: Category
      note?: string
      triggerText?: string
      actionText?: string
      boundaryText?: string
      evidenceText?: string
      successCriteria?: string
      lifecycleStatus?: Principle['lifecycleStatus']
      reviewDueAt?: number
      aiConclusion?: string
    }
  | {
      kind: 'principle.update'
      id: number
      title: string
      category?: Category
      note?: string
      triggerText?: string
      actionText?: string
      boundaryText?: string
      evidenceText?: string
      successCriteria?: string
      lifecycleStatus?: Principle['lifecycleStatus']
      reviewDueAt?: number
      aiConclusion?: string
    }
  | { kind: 'principle.delete'; id: number }
  | { kind: 'principle.exception.add'; principleAId: number; principleBId: number; contextText: string; priorityPrincipleId: number; reviewDueAt?: number }
  | { kind: 'principle.exception.archive'; id: number }
  | { kind: 'project.add'; title: string; objective?: string; why?: string; expectedFruit?: string; dueAt?: number }
  | {
      kind: 'project.update'
      id: number
      title: string
      objective?: string
      why?: string
      expectedFruit?: string
      status?: Project['status']
      dueAt?: number
    }
  | { kind: 'project.archive'; id: number }
  /** 人生大树种新枝：建项目 + 可选的第一步行动，一次落库；返回新项目 id */
  | {
      kind: 'project.sprout'
      title: string
      objective?: string
      why?: string
      expectedFruit?: string
      firstActionTitle?: string
    }
  | {
      kind: 'action.add'
      title: string
      priority?: number
      minutes?: number
      energy?: Action['energy']
      context?: Action['context']
      projectId?: number
      parentId?: number
      dependsOnIds?: number[]
      dueAt?: number
      repeatRule?: Action['repeatRule']
      today?: boolean
      notes?: string
    }
  | { kind: 'action.complete'; id: number }
  | { kind: 'action.status'; id: number; status: Action['status'] }
  | {
      kind: 'action.update'
      id: number
      title: string
      priority?: number
      minutes?: number
      energy?: Action['energy']
      context?: Action['context']
      projectId?: number
      parentId?: number
      dependsOnIds?: number[]
      dueAt?: number
      repeatRule?: Action['repeatRule']
      today?: boolean
      notes?: string
    }
  | { kind: 'action.defer'; id: number; dueAt?: number }
  | { kind: 'action.delete'; id: number }
  | { kind: 'checkin.upsert'; day: string; mood: number; energy: number; note?: string }
  | {
      kind: 'decision.add'
      question: string
      category?: Category
      principleIds?: number[]
      pros?: WeightedItem[]
      cons?: WeightedItem[]
      conclusion: '做' | '不做'
      reason?: string
      aiAdvice?: string
      includeExperiments?: boolean
      clarifications?: {question:string;answer:string}[]
      experiment?: {hypothesis:string;expectedResult:string;reviewDueAt:number}
    }
  | { kind: 'decision.delete'; id: number }
  | { kind: 'decision.experiment.update'; id: number; experimentStatus?: Decision['experimentStatus']; hypothesis?: string; expectedResult?: string; actualResult?: string; reviewDueAt?: number; aiConclusion?: string; actionId?: number; processReview?:string;outcomeFactors?:string }
  | { kind: 'portrait.save'; day: string; zodiac: number; evaluation: string; reason: string }
  | { kind: 'mbti.self_report'; mbtiType: string; note?: string }
  | {
      kind: 'mbti.save'
      mbtiType: string
      targetType: string
      axes: MbtiSnapshot['axes']
      summary: string
      evidence: string[]
      principleChanges: string[]
      decisionChanges: string[]
      recommendations?: MbtiRecommendation[]
      confidence?: number
      selfReportId?: number
      sourcePrinciples: number
      sourceDecisions: number
      sourceFingerprint?: string
      sourceEvidence?: import('./lib/mbti-evidence').SourceEvidence[]
    }
  | { kind: 'life_tree.save'; data: LifeTreeMeta }

/** 页面写操作入口：落库后自动刷新全局状态；个别 op 会带回新行 id */
export async function write(op: WriteOp): Promise<{ projectId?: number }> {
  const res = await fetch('/api/write', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(op),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    const msg = (body as { error?: string } | null)?.error ?? `HTTP ${res.status}`
    throw new Error(`写入失败：${msg}`)
  }
  const body = (await res.json().catch(() => null)) as { projectId?: number } | null
  await refreshState()
  return { projectId: typeof body?.projectId === 'number' ? body.projectId : undefined }
}

/** 对一次写操作审批给出结论。返回 false 表示审批已过期（如页面断开过）。 */
export async function postConfirm(id: string, approved: boolean): Promise<boolean> {
  const res = await fetch('/api/chat/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, approved }),
  })
  return res.ok
}

/**
 * 发起一次对话，事件通过 onEvent 流式回调。
 * SSE 解析与后端 llm.ts 里的一致：data: 行 + 空行分隔。
 */
export async function streamChat(
  text: string,
  ai: AiConfig,
  search: boolean,
  onEvent: (e: AgentEvent) => void,
  signal: AbortSignal,
  sessionId = 'default',
): Promise<void> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, sessionId, ai, search }),
    signal,
  })

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`服务返回 HTTP ${res.status}：${body.slice(0, 200)}`)
  }
  if (!res.body) throw new Error('服务没有返回流式响应体')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let sep: number
    while ((sep = findSeparator(buffer)) !== -1) {
      const raw = buffer.slice(0, sep)
      buffer = buffer.slice(sep).replace(/^(\r?\n){2}/, '')
      const payload = raw
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .join('')
      if (!payload) continue
      try {
        onEvent(JSON.parse(payload) as AgentEvent)
      } catch {
        // 忽略坏帧，不影响后续事件
      }
    }
  }
}

function findSeparator(buf: string): number {
  const a = buf.indexOf('\n\n')
  const b = buf.indexOf('\r\n\r\n')
  if (a === -1) return b
  if (b === -1) return a
  return Math.min(a, b)
}
