/**
 * 领域类型与日期工具。数据全在本机 SQLite（server/db.ts），页面读写走 src/api.ts。
 * 浏览器 IndexedDB 是旧版遗留，已不再使用，只留 clearLegacyDb() 把它清掉。
 */

export type Category = '消费' | '工作' | '人际' | '健康' | '学习' | '通用'

export const CATEGORIES: Category[] = ['消费', '工作', '人际', '健康', '学习', '通用']

export interface Principle {
  id?: number
  title: string
  category: Category
  note?: string
  triggerText: string
  actionText: string
  boundaryText: string
  evidenceText: string
  successCriteria: string
  lifecycleStatus: 'draft' | 'experiment' | 'formal' | 'archived'
  reviewDueAt?: number
  aiConclusion: string
  usageCount: number
  createdAt: number
  updatedAt?: number
}

export interface WeightedItem {
  text: string
  weight: number // 1-5
}

export interface Decision {
  id?: number
  question: string
  category: Category
  principleIds: number[]
  pros: WeightedItem[]
  cons: WeightedItem[]
  conclusion: '做' | '不做' | '待决策'
  reason: string
  aiAdvice?: string
  experimentStatus: 'none' | 'draft' | 'experiment' | 'reviewed'
  hypothesis: string
  expectedResult: string
  actualResult: string
  reviewDueAt?: number
  aiConclusion: string
  actionId?: number
  createdAt: number
  updatedAt?: number
  basis?: {
    version?: number
    capturedAt?: number
    principles?: {id:number;title:string;category:string;lifecycleStatus:string;note?:string;triggerText?:string;actionText?:string;boundaryText?:string}[]
    clarifications?: {question:string;answer:string}[]
  }
  processReview?: string
  outcomeFactors?: string
}

export interface Project {
  id?: number
  title: string
  objective: string
  /** 人生大树枝条：为什么种它 */
  why?: string
  /** 人生大树枝条：期待结出的果实 */
  expectedFruit?: string
  status: 'active' | 'paused' | 'completed' | 'archived'
  dueAt?: number
  createdAt: number
  updatedAt: number
}

export interface PrincipleException {
  id?: number
  principleAId: number
  principleBId: number
  contextText: string
  priorityPrincipleId: number
  reviewDueAt?: number
  status: 'active' | 'archived'
  createdAt: number
}

export interface MbtiSelfReport {
  id?: number
  mbtiType: string
  note: string
  createdAt: number
}

export interface Attachment {
  id?: number
  projectId?: number
  actionId?: number
  originalName: string
  storedName: string
  mime: string
  bytes: number
  createdAt: number
}

export interface Action {
  id?: number
  title: string
  priority: 1 | 2 | 3 // 3 最高
  minutes: number // 预计时长
  energy: '低' | '中' | '高'
  context: '任意' | '家' | '公司'
  status: 'todo' | 'in_progress' | 'blocked' | 'done' | 'abandoned'
  doneAt?: number
  projectId?: number
  parentId?: number
  dependsOnIds: number[]
  dueAt?: number
  repeatRule: 'none' | 'daily' | 'weekly' | 'monthly'
  today: boolean
  notes: string
  createdAt: number
  updatedAt?: number
}

export interface CheckIn {
  day: string // YYYY-MM-DD，主键
  mood: number // 1-5
  energy: number // 1-5
  note?: string
  createdAt: number
}

/** 一天一张的生肖画像：AI 根据当天打卡与行为选出最契合的生肖 */
export interface ZodiacPortrait {
  day: string // YYYY-MM-DD，主键
  zodiac: number // 1-12，对应闪卡目录编号
  evaluation: string
  reason: string
  createdAt: number
}

/** AI 根据原则与决策生成的行为倾向快照，不是心理诊断。 */
export interface MbtiSnapshot {
  id?: number
  type: string
  targetType: string
  /** 分数越高越偏向键名字母：E / S / T / J，反向分别是 I / N / F / P。 */
  axes: { E: number; S: number; T: number; J: number }
  summary: string
  evidence: string[]
  principleChanges: string[]
  decisionChanges: string[]
  recommendations: MbtiRecommendation[]
  confidence: number
  selfReportId?: number
  sourcePrinciples: number
  sourceDecisions: number
  createdAt: number
  sourceFingerprint?: string
  sourceEvidence?: import('./lib/mbti-evidence').SourceEvidence[]
}

export interface MbtiRecommendation {
  kind: 'principle' | 'decision'
  title: string
  detail: string
  evidence: string[]
  reviewDays: number
}

/**
 * 清掉旧版遗留的 IndexedDB。
 * 数据早已全在 SQLite，这份副本只会被误当成备份再迁回去（曾把删掉的示例原则搬回来），所以直接删库。
 */
export function clearLegacyDb(): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase('life-os')
    req.onsuccess = () => resolve()
    req.onerror = () => resolve()
    req.onblocked = () => resolve()
  })
}

export function todayStr(): string {
  const d = new Date()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function dayStr(ts: number): string {
  const d = new Date(ts)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function fmtTime(ts: number): string {
  const d = new Date(ts)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const h = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day} ${h}:${min}`
}
