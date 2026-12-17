import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { decisionPrinciples } from '../src/lib/decision-policy.ts'
import { mbtiSourceFingerprint, mbtiSources, normalizeSourceEvidence, type SourceEvidence } from '../src/lib/mbti-evidence.ts'

/**
 * SQLite 主库。
 * 只监听本机，浏览器端 IndexedDB 通过 /api/migrate 一次性迁入，之后 SQLite 为准。
 */

const here = dirname(fileURLToPath(import.meta.url))
export const DB_PATH = process.env.LIFE_OS_DB_PATH ? resolve(process.env.LIFE_OS_DB_PATH) : resolve(here, '..', 'data', 'life-os.db')
mkdirSync(dirname(DB_PATH), { recursive: true })

export const db = new DatabaseSync(DB_PATH)

db.exec('PRAGMA journal_mode = WAL')
db.exec('PRAGMA foreign_keys = ON')

db.exec(`
CREATE TABLE IF NOT EXISTS principles (
  id          INTEGER PRIMARY KEY,
  title       TEXT    NOT NULL,
  category    TEXT    NOT NULL,
  note        TEXT,
  usage_count INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS decisions (
  id            INTEGER PRIMARY KEY,
  question      TEXT    NOT NULL,
  category      TEXT    NOT NULL,
  principle_ids TEXT    NOT NULL DEFAULT '[]',
  pros          TEXT    NOT NULL DEFAULT '[]',
  cons          TEXT    NOT NULL DEFAULT '[]',
  conclusion    TEXT    NOT NULL,
  reason        TEXT    NOT NULL DEFAULT '',
  ai_advice     TEXT,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS actions (
  id         INTEGER PRIMARY KEY,
  title      TEXT    NOT NULL,
  priority   INTEGER NOT NULL DEFAULT 1,
  minutes    INTEGER NOT NULL DEFAULT 30,
  energy     TEXT    NOT NULL DEFAULT '中',
  context    TEXT    NOT NULL DEFAULT '任意',
  status     TEXT    NOT NULL DEFAULT 'todo',
  done_at    INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS checkins (
  day        TEXT    PRIMARY KEY,
  mood       INTEGER NOT NULL,
  energy     INTEGER NOT NULL,
  note       TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS zodiac_portraits (
  day        TEXT    PRIMARY KEY,
  zodiac     INTEGER NOT NULL,
  evaluation TEXT    NOT NULL,
  reason     TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mbti_snapshots (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  mbti_type              TEXT    NOT NULL,
  target_type            TEXT    NOT NULL,
  axes_json              TEXT    NOT NULL,
  summary                TEXT    NOT NULL,
  evidence_json          TEXT    NOT NULL DEFAULT '[]',
  principle_changes_json TEXT    NOT NULL DEFAULT '[]',
  decision_changes_json  TEXT    NOT NULL DEFAULT '[]',
  source_principles      INTEGER NOT NULL DEFAULT 0,
  source_decisions       INTEGER NOT NULL DEFAULT 0,
  created_at             INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT    NOT NULL DEFAULT 'default',
  role       TEXT    NOT NULL,
  content    TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tool_calls (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id INTEGER,
  name       TEXT    NOT NULL,
  args       TEXT    NOT NULL DEFAULT '{}',
  result     TEXT,
  ok         INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_actions_status  ON actions(status);
CREATE INDEX IF NOT EXISTS idx_decisions_time  ON decisions(created_at);
CREATE INDEX IF NOT EXISTS idx_principles_cat  ON principles(category);
CREATE INDEX IF NOT EXISTS idx_messages_sess   ON messages(session_id, id);
CREATE INDEX IF NOT EXISTS idx_mbti_time       ON mbti_snapshots(created_at);
`)

/**
 * SQLite 的 CREATE TABLE IF NOT EXISTS 不会为老库补新字段。人生系统已经有真实
 * 数据，不能靠重建表升级；这里用幂等 ALTER TABLE 把新能力平滑加到现有数据库。
 */
function addColumn(table: string, definition: string) {
  try {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!/duplicate column name/i.test(message)) throw error
  }
}

addColumn('principles', "trigger_text TEXT NOT NULL DEFAULT ''")
addColumn('principles', "action_text TEXT NOT NULL DEFAULT ''")
addColumn('principles', "boundary_text TEXT NOT NULL DEFAULT ''")
addColumn('principles', "evidence_text TEXT NOT NULL DEFAULT ''")
addColumn('principles', "success_criteria TEXT NOT NULL DEFAULT ''")
addColumn('principles', "lifecycle_status TEXT NOT NULL DEFAULT 'formal'")
addColumn('principles', 'review_due_at INTEGER')
addColumn('principles', "ai_conclusion TEXT NOT NULL DEFAULT ''")
addColumn('principles', 'updated_at INTEGER')

addColumn('decisions', "experiment_status TEXT NOT NULL DEFAULT 'none'")
addColumn('decisions', "hypothesis TEXT NOT NULL DEFAULT ''")
addColumn('decisions', "expected_result TEXT NOT NULL DEFAULT ''")
addColumn('decisions', "actual_result TEXT NOT NULL DEFAULT ''")
addColumn('decisions', 'review_due_at INTEGER')
addColumn('decisions', "ai_conclusion TEXT NOT NULL DEFAULT ''")
addColumn('decisions', 'action_id INTEGER')
addColumn('decisions', 'updated_at INTEGER')
addColumn('decisions', "basis_json TEXT NOT NULL DEFAULT '{}'")
addColumn('decisions', "process_review TEXT NOT NULL DEFAULT ''")
addColumn('decisions', "outcome_factors TEXT NOT NULL DEFAULT ''")

addColumn('actions', 'project_id INTEGER')
addColumn('actions', 'parent_id INTEGER')
addColumn('actions', "depends_on_json TEXT NOT NULL DEFAULT '[]'")
addColumn('actions', 'due_at INTEGER')
addColumn('actions', "repeat_rule TEXT NOT NULL DEFAULT 'none'")
addColumn('actions', 'today INTEGER NOT NULL DEFAULT 0')
addColumn('actions', "notes TEXT NOT NULL DEFAULT ''")
addColumn('actions', 'updated_at INTEGER')

addColumn('mbti_snapshots', "recommendations_json TEXT NOT NULL DEFAULT '[]'")
addColumn('mbti_snapshots', 'confidence INTEGER NOT NULL DEFAULT 0')
addColumn('mbti_snapshots', 'self_report_id INTEGER')
addColumn('mbti_snapshots', "source_fingerprint TEXT NOT NULL DEFAULT ''")
addColumn('mbti_snapshots', "source_evidence_json TEXT NOT NULL DEFAULT '[]'")

db.exec(`
CREATE TABLE IF NOT EXISTS projects (
  id             INTEGER PRIMARY KEY,
  title          TEXT    NOT NULL,
  objective      TEXT    NOT NULL DEFAULT '',
  why_text       TEXT    NOT NULL DEFAULT '',
  expected_fruit TEXT    NOT NULL DEFAULT '',
  status         TEXT    NOT NULL DEFAULT 'active',
  due_at         INTEGER,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS principle_exceptions (
  id                    INTEGER PRIMARY KEY,
  principle_a_id        INTEGER NOT NULL,
  principle_b_id        INTEGER NOT NULL,
  context_text          TEXT    NOT NULL,
  priority_principle_id INTEGER NOT NULL,
  review_due_at         INTEGER,
  status                TEXT    NOT NULL DEFAULT 'active',
  created_at            INTEGER NOT NULL,
  FOREIGN KEY(principle_a_id) REFERENCES principles(id),
  FOREIGN KEY(principle_b_id) REFERENCES principles(id),
  FOREIGN KEY(priority_principle_id) REFERENCES principles(id)
);

CREATE TABLE IF NOT EXISTS mbti_self_reports (
  id         INTEGER PRIMARY KEY,
  mbti_type  TEXT    NOT NULL,
  note       TEXT    NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS attachments (
  id            INTEGER PRIMARY KEY,
  project_id    INTEGER,
  action_id     INTEGER,
  original_name TEXT    NOT NULL,
  stored_name   TEXT    NOT NULL UNIQUE,
  mime          TEXT    NOT NULL,
  bytes         INTEGER NOT NULL,
  created_at    INTEGER NOT NULL,
  FOREIGN KEY(project_id) REFERENCES projects(id),
  FOREIGN KEY(action_id) REFERENCES actions(id)
);

CREATE TABLE IF NOT EXISTS life_tree (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  data_json  TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_actions_project ON actions(project_id, status);
CREATE INDEX IF NOT EXISTS idx_actions_due     ON actions(due_at);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
CREATE INDEX IF NOT EXISTS idx_mbti_reports    ON mbti_self_reports(created_at);
`)

// 先创建表再升级；全新数据库也必须能启动。
addColumn('projects', "why_text TEXT NOT NULL DEFAULT ''")
addColumn('projects', "expected_fruit TEXT NOT NULL DEFAULT ''")

/** node:sqlite 返回的行对象是 null 原型，转成普通对象再用 */
function plain<T>(row: unknown): T {
  return Object.assign({}, row) as T
}

function json<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export interface PrincipleRow {
  id: number
  title: string
  category: string
  note: string | null
  triggerText: string
  actionText: string
  boundaryText: string
  evidenceText: string
  successCriteria: string
  lifecycleStatus: 'draft' | 'experiment' | 'formal' | 'archived'
  reviewDueAt: number | null
  aiConclusion: string
  usageCount: number
  createdAt: number
  updatedAt: number | null
}

export interface DecisionRow {
  id: number
  question: string
  category: string
  principleIds: number[]
  pros: { text: string; weight: number }[]
  cons: { text: string; weight: number }[]
  conclusion: string
  reason: string
  aiAdvice: string | null
  experimentStatus: 'none' | 'draft' | 'experiment' | 'reviewed'
  hypothesis: string
  expectedResult: string
  actualResult: string
  reviewDueAt: number | null
  aiConclusion: string
  actionId: number | null
  createdAt: number
  updatedAt: number | null
  basis: Record<string, unknown>
  processReview: string
  outcomeFactors: string
}

export interface ActionRow {
  id: number
  title: string
  priority: number
  minutes: number
  energy: string
  context: string
  status: 'todo' | 'in_progress' | 'blocked' | 'done' | 'abandoned'
  doneAt: number | null
  projectId: number | null
  parentId: number | null
  dependsOnIds: number[]
  dueAt: number | null
  repeatRule: string
  today: boolean
  notes: string
  createdAt: number
  updatedAt: number | null
}

export interface ProjectRow {
  id: number
  title: string
  objective: string
  why: string
  expectedFruit: string
  status: 'active' | 'paused' | 'completed' | 'archived'
  dueAt: number | null
  createdAt: number
  updatedAt: number
}

export interface PrincipleExceptionRow {
  id: number
  principleAId: number
  principleBId: number
  contextText: string
  priorityPrincipleId: number
  reviewDueAt: number | null
  status: 'active' | 'archived'
  createdAt: number
}

export interface MbtiSelfReportRow {
  id: number
  mbtiType: string
  note: string
  createdAt: number
}

export interface AttachmentRow {
  id: number
  projectId: number | null
  actionId: number | null
  originalName: string
  storedName: string
  mime: string
  bytes: number
  createdAt: number
}

export interface MbtiRecommendation {
  kind: 'principle' | 'decision'
  title: string
  detail: string
  evidence: string[]
  reviewDays: number
}

export interface CheckInRow {
  day: string
  mood: number
  energy: number
  note: string | null
  createdAt: number
}

export interface ZodiacPortraitRow {
  day: string
  zodiac: number
  evaluation: string
  reason: string
  createdAt: number
}

export interface MbtiSnapshotRow {
  id: number
  type: string
  targetType: string
  axes: { E: number; S: number; T: number; J: number }
  summary: string
  evidence: string[]
  principleChanges: string[]
  decisionChanges: string[]
  recommendations: MbtiRecommendation[]
  confidence: number
  selfReportId: number | null
  sourcePrinciples: number
  sourceDecisions: number
  createdAt: number
  sourceFingerprint: string
  sourceEvidence: SourceEvidence[]
}

/* ---------- 读取 ---------- */

export function allPrinciples(): PrincipleRow[] {
  return db
    .prepare('SELECT * FROM principles ORDER BY category, id')
    .all()
    .map((r) => {
      const o = plain<Record<string, unknown>>(r)
      return {
        id: o.id as number,
        title: o.title as string,
        category: o.category as string,
        note: (o.note as string | null) ?? null,
        triggerText: (o.trigger_text as string) ?? '',
        actionText: (o.action_text as string) ?? '',
        boundaryText: (o.boundary_text as string) ?? '',
        evidenceText: (o.evidence_text as string) ?? '',
        successCriteria: (o.success_criteria as string) ?? '',
        lifecycleStatus: (o.lifecycle_status as PrincipleRow['lifecycleStatus']) ?? 'formal',
        reviewDueAt: (o.review_due_at as number | null) ?? null,
        aiConclusion: (o.ai_conclusion as string) ?? '',
        usageCount: o.usage_count as number,
        createdAt: o.created_at as number,
        updatedAt: (o.updated_at as number | null) ?? null,
      }
    })
}

export function allActions(): ActionRow[] {
  return db
    .prepare('SELECT * FROM actions ORDER BY status, priority DESC, id DESC')
    .all()
    .map((r) => {
      const o = plain<Record<string, unknown>>(r)
      return {
        id: o.id as number,
        title: o.title as string,
        priority: o.priority as number,
        minutes: o.minutes as number,
        energy: o.energy as string,
        context: o.context as string,
        status: o.status as ActionRow['status'],
        doneAt: (o.done_at as number | null) ?? null,
        projectId: (o.project_id as number | null) ?? null,
        parentId: (o.parent_id as number | null) ?? null,
        dependsOnIds: json<number[]>(o.depends_on_json, []),
        dueAt: (o.due_at as number | null) ?? null,
        repeatRule: (o.repeat_rule as string) ?? 'none',
        today: Boolean(o.today),
        notes: (o.notes as string) ?? '',
        createdAt: o.created_at as number,
        updatedAt: (o.updated_at as number | null) ?? null,
      }
    })
}

export function allProjects(): ProjectRow[] {
  return db
    .prepare('SELECT * FROM projects ORDER BY CASE status WHEN \'active\' THEN 0 WHEN \'paused\' THEN 1 ELSE 2 END, updated_at DESC, id DESC')
    .all()
    .map((r) => {
      const o = plain<Record<string, unknown>>(r)
      return {
        id: o.id as number,
        title: o.title as string,
        objective: (o.objective as string) ?? '',
        why: (o.why_text as string) ?? '',
        expectedFruit: (o.expected_fruit as string) ?? '',
        status: o.status as ProjectRow['status'],
        dueAt: (o.due_at as number | null) ?? null,
        createdAt: o.created_at as number,
        updatedAt: o.updated_at as number,
      }
    })
}

export function allPrincipleExceptions(): PrincipleExceptionRow[] {
  return db
    .prepare('SELECT * FROM principle_exceptions WHERE status = \'active\' ORDER BY created_at DESC')
    .all()
    .map((r) => {
      const o = plain<Record<string, unknown>>(r)
      return {
        id: o.id as number,
        principleAId: o.principle_a_id as number,
        principleBId: o.principle_b_id as number,
        contextText: o.context_text as string,
        priorityPrincipleId: o.priority_principle_id as number,
        reviewDueAt: (o.review_due_at as number | null) ?? null,
        status: o.status as PrincipleExceptionRow['status'],
        createdAt: o.created_at as number,
      }
    })
}

export function allMbtiSelfReports(limit = 40): MbtiSelfReportRow[] {
  return db
    .prepare('SELECT * FROM mbti_self_reports ORDER BY created_at DESC, id DESC LIMIT ?')
    .all(limit)
    .map((r) => {
      const o = plain<Record<string, unknown>>(r)
      return {
        id: o.id as number,
        mbtiType: o.mbti_type as string,
        note: (o.note as string) ?? '',
        createdAt: o.created_at as number,
      }
    })
}

export function allAttachments(): AttachmentRow[] {
  return db
    .prepare('SELECT * FROM attachments ORDER BY created_at DESC')
    .all()
    .map((r) => {
      const o = plain<Record<string, unknown>>(r)
      return {
        id: o.id as number,
        projectId: (o.project_id as number | null) ?? null,
        actionId: (o.action_id as number | null) ?? null,
        originalName: o.original_name as string,
        storedName: o.stored_name as string,
        mime: o.mime as string,
        bytes: o.bytes as number,
        createdAt: o.created_at as number,
      }
    })
}

export function allDecisions(limit = 200): DecisionRow[] {
  return db
    .prepare('SELECT * FROM decisions ORDER BY created_at DESC LIMIT ?')
    .all(limit)
    .map((r) => {
      const o = plain<Record<string, unknown>>(r)
      return {
        id: o.id as number,
        question: o.question as string,
        category: o.category as string,
        principleIds: json<number[]>(o.principle_ids, []),
        pros: json<{ text: string; weight: number }[]>(o.pros, []),
        cons: json<{ text: string; weight: number }[]>(o.cons, []),
        conclusion: o.conclusion as string,
        reason: (o.reason as string) ?? '',
        aiAdvice: (o.ai_advice as string | null) ?? null,
        experimentStatus: (o.experiment_status as DecisionRow['experimentStatus']) ?? 'none',
        hypothesis: (o.hypothesis as string) ?? '',
        expectedResult: (o.expected_result as string) ?? '',
        actualResult: (o.actual_result as string) ?? '',
        reviewDueAt: (o.review_due_at as number | null) ?? null,
        aiConclusion: (o.ai_conclusion as string) ?? '',
        actionId: (o.action_id as number | null) ?? null,
        createdAt: o.created_at as number,
        updatedAt: (o.updated_at as number | null) ?? null,
        basis: json<Record<string, unknown>>(o.basis_json, {}),
        processReview: (o.process_review as string) ?? '',
        outcomeFactors: (o.outcome_factors as string) ?? '',
      }
    })
}

export function allCheckIns(limit = 400): CheckInRow[] {
  return db
    .prepare('SELECT * FROM checkins ORDER BY day DESC LIMIT ?')
    .all(limit)
    .map((r) => {
      const o = plain<Record<string, unknown>>(r)
      return {
        day: o.day as string,
        mood: o.mood as number,
        energy: o.energy as number,
        note: (o.note as string | null) ?? null,
        createdAt: o.created_at as number,
      }
    })
}

export function allPortraits(): ZodiacPortraitRow[] {
  return db
    .prepare('SELECT * FROM zodiac_portraits ORDER BY day DESC')
    .all()
    .map((r) => {
      const o = plain<Record<string, unknown>>(r)
      return {
        day: o.day as string,
        zodiac: o.zodiac as number,
        evaluation: o.evaluation as string,
        reason: o.reason as string,
        createdAt: o.created_at as number,
      }
    })
}

export function allMbtiSnapshots(limit = 40): MbtiSnapshotRow[] {
  return db
    .prepare('SELECT * FROM mbti_snapshots ORDER BY created_at DESC, id DESC LIMIT ?')
    .all(limit)
    .map((r) => {
      const o = plain<Record<string, unknown>>(r)
      return {
        id: o.id as number,
        type: o.mbti_type as string,
        targetType: o.target_type as string,
        axes: json<MbtiSnapshotRow['axes']>(o.axes_json, { E: 50, S: 50, T: 50, J: 50 }),
        summary: o.summary as string,
        evidence: json<string[]>(o.evidence_json, []),
        principleChanges: json<string[]>(o.principle_changes_json, []),
        decisionChanges: json<string[]>(o.decision_changes_json, []),
        recommendations: json<MbtiRecommendation[]>(o.recommendations_json, []),
        confidence: Number(o.confidence ?? 0),
        selfReportId: (o.self_report_id as number | null) ?? null,
        sourcePrinciples: o.source_principles as number,
        sourceDecisions: o.source_decisions as number,
        sourceFingerprint: (o.source_fingerprint as string) ?? '',
        sourceEvidence: json<SourceEvidence[]>(o.source_evidence_json, []),
        createdAt: o.created_at as number,
      }
    })
}

/** 人生大树附属信息（种子 + 根系手动校准）；树本体由 projects/actions/principles/decisions 投影 */
export function getLifeTreeDoc(): unknown | null {
  const row = plain<{ data_json?: string } | undefined>(
    db.prepare('SELECT data_json FROM life_tree WHERE id = 1').get() as Record<string, unknown> | undefined,
  )
  if (!row?.data_json) return null
  return json<unknown | null>(row.data_json, null)
}

export function saveLifeTreeDoc(dataJson: string): void {
  db.prepare(
    `INSERT INTO life_tree (id, data_json, updated_at) VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`,
  ).run(dataJson, Date.now())
}

export function counts() {
  const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n
  return {
    principles: one('SELECT COUNT(*) AS n FROM principles'),
    decisions: one('SELECT COUNT(*) AS n FROM decisions'),
    projects: one('SELECT COUNT(*) AS n FROM projects'),
    actions: one('SELECT COUNT(*) AS n FROM actions'),
    actionsTodo: one("SELECT COUNT(*) AS n FROM actions WHERE status IN ('todo', 'in_progress', 'blocked')"),
    checkins: one('SELECT COUNT(*) AS n FROM checkins'),
    messages: one('SELECT COUNT(*) AS n FROM messages'),
  }
}

/* ---------- 写入 ---------- */

export interface MigratePayload {
  principles?: Partial<PrincipleRow>[]
  decisions?: Partial<DecisionRow>[]
  actions?: Partial<ActionRow>[]
  checkins?: Partial<CheckInRow>[]
}

/**
 * 从浏览器 IndexedDB 迁入。幂等：全部按主键 upsert，
 * 同一份数据重复迁移不会产生重复行，也不会覆盖掉更新的记录。
 */
export function migrate(payload: MigratePayload) {
  const result = { principles: 0, decisions: 0, actions: 0, checkins: 0 }

  const upPrinciple = db.prepare(`
    INSERT INTO principles (id, title, category, note, usage_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title       = excluded.title,
      category    = excluded.category,
      note        = excluded.note,
      usage_count = MAX(principles.usage_count, excluded.usage_count)
  `)
  const upDecision = db.prepare(`
    INSERT INTO decisions (id, question, category, principle_ids, pros, cons, conclusion, reason, ai_advice, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      question = excluded.question, category = excluded.category,
      principle_ids = excluded.principle_ids, pros = excluded.pros, cons = excluded.cons,
      conclusion = excluded.conclusion, reason = excluded.reason, ai_advice = excluded.ai_advice
  `)
  const upAction = db.prepare(`
    INSERT INTO actions (id, title, priority, minutes, energy, context, status, done_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title, priority = excluded.priority, minutes = excluded.minutes,
      energy = excluded.energy, context = excluded.context, status = excluded.status,
      done_at = excluded.done_at
  `)
  const upCheckIn = db.prepare(`
    INSERT INTO checkins (day, mood, energy, note, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(day) DO UPDATE SET
      mood = excluded.mood, energy = excluded.energy, note = excluded.note
  `)

  db.exec('BEGIN')
  try {
    for (const p of payload.principles ?? []) {
      if (!p.id || !p.title) continue
      upPrinciple.run(
        p.id,
        p.title,
        p.category ?? '通用',
        p.note ?? null,
        p.usageCount ?? 0,
        p.createdAt ?? Date.now(),
      )
      result.principles++
    }
    for (const d of payload.decisions ?? []) {
      if (!d.id || !d.question) continue
      upDecision.run(
        d.id,
        d.question,
        d.category ?? '通用',
        JSON.stringify(d.principleIds ?? []),
        JSON.stringify(d.pros ?? []),
        JSON.stringify(d.cons ?? []),
        d.conclusion ?? '不做',
        d.reason ?? '',
        d.aiAdvice ?? null,
        d.createdAt ?? Date.now(),
      )
      result.decisions++
    }
    for (const a of payload.actions ?? []) {
      if (!a.id || !a.title) continue
      upAction.run(
        a.id,
        a.title,
        a.priority ?? 1,
        a.minutes ?? 30,
        a.energy ?? '中',
        a.context ?? '任意',
        a.status ?? 'todo',
        a.doneAt ?? null,
        a.createdAt ?? Date.now(),
      )
      result.actions++
    }
    for (const c of payload.checkins ?? []) {
      if (!c.day) continue
      upCheckIn.run(c.day, c.mood ?? 3, c.energy ?? 3, c.note ?? null, c.createdAt ?? Date.now())
      result.checkins++
    }
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return result
}

/* ---------- 智能体写入（经审批闸门调用） ---------- */

export function upsertCheckin(day: string, mood: number, energy: number, note: string | null) {
  db.prepare(
    `INSERT INTO checkins (day, mood, energy, note, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(day) DO UPDATE SET mood = excluded.mood, energy = excluded.energy, note = excluded.note`,
  ).run(day, mood, energy, note, Date.now())
}

export function insertAction(a: {
  title: string
  priority: number
  minutes: number
  energy: string
  context: string
  projectId?: number | null
  parentId?: number | null
  dependsOnIds?: number[]
  dueAt?: number | null
  repeatRule?: string
  today?: boolean
  notes?: string
}): number {
  const now = Date.now()
  const info = db
    .prepare(
      `INSERT INTO actions (
        title, priority, minutes, energy, context, status, project_id, parent_id,
        depends_on_json, due_at, repeat_rule, today, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'todo', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      a.title,
      a.priority,
      a.minutes,
      a.energy,
      a.context,
      a.projectId ?? null,
      a.parentId ?? null,
      JSON.stringify(a.dependsOnIds ?? []),
      a.dueAt ?? null,
      a.repeatRule ?? 'none',
      a.today ? 1 : 0,
      a.notes ?? '',
      now,
      now,
    )
  return Number(info.lastInsertRowid)
}

/** 在待办里按标题找行动：先精确，再包含匹配。返回候选供工具层决定。 */
export function findTodoActions(title: string): ActionRow[] {
  const todos = allActions().filter((a) => a.status === 'todo')
  const exact = todos.filter((a) => a.title === title)
  if (exact.length > 0) return exact
  return todos.filter((a) => a.title.includes(title) || title.includes(a.title))
}

export function completeAction(id: number) {
  const blocked = blockedDependencies(id)
  if (blocked.length > 0) throw new Error('前置行动尚未完成，暂时不能完成这项行动')
  const now = Date.now()
  db.prepare("UPDATE actions SET status = 'done', done_at = ?, updated_at = ? WHERE id = ?").run(now, now, id)
}

function blockedDependencies(id: number): number[] {
  const row = db.prepare('SELECT depends_on_json FROM actions WHERE id = ?').get(id) as { depends_on_json?: string } | undefined
  if (!row) throw new Error('行动不存在')
  const dependencies = json<number[]>(row.depends_on_json, [])
  if (dependencies.length === 0) return []
  const done = db.prepare("SELECT id FROM actions WHERE id IN (" + dependencies.map(() => '?').join(',') + ") AND status = 'done'")
    .all(...dependencies)
    .map((r) => plain<{ id: number }>(r).id)
  return dependencies.filter((depId) => !done.includes(depId))
}

export function setActionStatus(id: number, status: ActionRow['status']) {
  if (status === 'done') return completeAction(id)
  if (status === 'in_progress' && blockedDependencies(id).length > 0) {
    throw new Error('请先完成这项行动的前置行动')
  }
  const now = Date.now()
  db.prepare('UPDATE actions SET status = ?, done_at = NULL, updated_at = ? WHERE id = ?').run(status, now, id)
}

export function updateActionPlan(a: {
  id: number
  title: string
  priority: number
  minutes: number
  energy: string
  context: string
  projectId: number | null
  parentId: number | null
  dependsOnIds: number[]
  dueAt: number | null
  repeatRule: string
  today: boolean
  notes: string
}) {
  db.prepare(
    `UPDATE actions SET title = ?, priority = ?, minutes = ?, energy = ?, context = ?, project_id = ?, parent_id = ?,
       depends_on_json = ?, due_at = ?, repeat_rule = ?, today = ?, notes = ?, updated_at = ? WHERE id = ?`,
  ).run(
    a.title,
    a.priority,
    a.minutes,
    a.energy,
    a.context,
    a.projectId,
    a.parentId,
    JSON.stringify(a.dependsOnIds),
    a.dueAt,
    a.repeatRule,
    a.today ? 1 : 0,
    a.notes,
    Date.now(),
    a.id,
  )
}

export function deferAction(id: number, dueAt: number | null) {
  db.prepare('UPDATE actions SET due_at = ?, today = 0, status = \'todo\', updated_at = ? WHERE id = ?')
    .run(dueAt, Date.now(), id)
}

export function insertProject(p: { title: string; objective: string; why?: string; expectedFruit?: string; dueAt: number | null }): number {
  const now = Date.now()
  const info = db.prepare(
    `INSERT INTO projects (title, objective, why_text, expected_fruit, status, due_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'active', ?, ?, ?)`,
  ).run(p.title, p.objective, p.why ?? '', p.expectedFruit ?? '', p.dueAt, now, now)
  return Number(info.lastInsertRowid)
}

export function updateProject(p: {
  id: number
  title: string
  objective: string
  /** null / 缺省 = 保留原值（老调用方不传这两列，不能误清空） */
  why?: string | null
  expectedFruit?: string | null
  status: ProjectRow['status']
  dueAt: number | null
}) {
  db.prepare(
    `UPDATE projects
     SET title = ?, objective = ?,
         why_text = COALESCE(?, why_text), expected_fruit = COALESCE(?, expected_fruit),
         status = ?, due_at = ?, updated_at = ?
     WHERE id = ?`,
  ).run(p.title, p.objective, p.why ?? null, p.expectedFruit ?? null, p.status, p.dueAt, Date.now(), p.id)
}

export function archiveProject(id: number) {
  db.prepare("UPDATE projects SET status = 'archived', updated_at = ? WHERE id = ?").run(Date.now(), id)
}

export function insertPrinciple(p: {
  title: string
  category: string
  note: string | null
  triggerText?: string
  actionText?: string
  boundaryText?: string
  evidenceText?: string
  successCriteria?: string
  lifecycleStatus?: PrincipleRow['lifecycleStatus']
  reviewDueAt?: number | null
  aiConclusion?: string
}): number {
  const now = Date.now()
  const info = db
    .prepare('INSERT INTO principles (title, category, note, usage_count, created_at) VALUES (?, ?, ?, 0, ?)')
    .run(p.title, p.category, p.note, now)
  const id = Number(info.lastInsertRowid)
  db.prepare(
    `UPDATE principles SET trigger_text = ?, action_text = ?, boundary_text = ?, evidence_text = ?,
     success_criteria = ?, lifecycle_status = ?, review_due_at = ?, ai_conclusion = ?, updated_at = ? WHERE id = ?`,
  ).run(
    p.triggerText ?? '',
    p.actionText ?? '',
    p.boundaryText ?? '',
    p.evidenceText ?? '',
    p.successCriteria ?? '',
    p.lifecycleStatus ?? 'formal',
    p.reviewDueAt ?? null,
    p.aiConclusion ?? '',
    now,
    id,
  )
  return id
}

export function insertDecision(d: {
  question: string
  category: string
  conclusion: string
  reason: string
  aiAdvice: string | null
}): number {
  return insertDecisionFull({...d,principleIds:[],pros:[],cons:[]})
}

/* ---------- 页面写操作（决策台完整记录、删除等） ---------- */

export function deletePrinciple(id: number) {
  db.prepare('DELETE FROM principles WHERE id = ?').run(id)
}

export function updatePrinciple(p: {
  id: number
  title: string
  category: string
  note: string | null
  triggerText: string
  actionText: string
  boundaryText: string
  evidenceText: string
  successCriteria: string
  lifecycleStatus: PrincipleRow['lifecycleStatus']
  reviewDueAt: number | null
  aiConclusion: string
}) {
  db.prepare(
    `UPDATE principles SET title = ?, category = ?, note = ?, trigger_text = ?, action_text = ?, boundary_text = ?,
     evidence_text = ?, success_criteria = ?, lifecycle_status = ?, review_due_at = ?, ai_conclusion = ?, updated_at = ? WHERE id = ?`,
  ).run(
    p.title,
    p.category,
    p.note,
    p.triggerText,
    p.actionText,
    p.boundaryText,
    p.evidenceText,
    p.successCriteria,
    p.lifecycleStatus,
    p.reviewDueAt,
    p.aiConclusion,
    Date.now(),
    p.id,
  )
}

export function addPrincipleException(p: {
  principleAId: number
  principleBId: number
  contextText: string
  priorityPrincipleId: number
  reviewDueAt: number | null
}) {
  if (p.principleAId === p.principleBId) throw new Error('冲突例外需要两条不同的原则')
  if (![p.principleAId, p.principleBId].includes(p.priorityPrincipleId)) {
    throw new Error('优先原则必须来自这两条冲突原则')
  }
  db.prepare(
    `INSERT INTO principle_exceptions (
      principle_a_id, principle_b_id, context_text, priority_principle_id, review_due_at, status, created_at
    ) VALUES (?, ?, ?, ?, ?, 'active', ?)`,
  ).run(p.principleAId, p.principleBId, p.contextText, p.priorityPrincipleId, p.reviewDueAt, Date.now())
}

export function archivePrincipleException(id: number) {
  db.prepare("UPDATE principle_exceptions SET status = 'archived' WHERE id = ?").run(id)
}

export function deleteAction(id: number) {
  db.prepare('DELETE FROM actions WHERE id = ?').run(id)
}

export function insertMbtiSelfReport(p: { mbtiType: string; note: string }) {
  const info = db.prepare('INSERT INTO mbti_self_reports (mbti_type, note, created_at) VALUES (?, ?, ?)')
    .run(p.mbtiType, p.note, Date.now())
  return Number(info.lastInsertRowid)
}

/** 删决策时把引用过的原则使用次数还回去，否则「已在 N 次决策中使用」会只增不减 */
export function deleteDecision(id: number) {
  db.exec('BEGIN')
  try {
    const row = db.prepare('SELECT principle_ids FROM decisions WHERE id = ?').get(id) as
      | { principle_ids: string }
      | undefined
    if (!row) {
      db.exec('ROLLBACK')
      return
    }
    let ids: unknown = []
    try {
      ids = JSON.parse(row.principle_ids)
    } catch {
      ids = []
    }
    const drop = db.prepare('UPDATE principles SET usage_count = MAX(usage_count - 1, 0) WHERE id = ?')
    if (Array.isArray(ids)) for (const pid of ids) if (typeof pid === 'number') drop.run(pid)
    db.prepare('DELETE FROM decisions WHERE id = ?').run(id)
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

export interface WeightedItemInput {
  text: string
  weight: number
}

/** 决策台保存：带原则引用与利弊清单，同事务累计原则使用次数 */
export function insertDecisionFull(d: {
  question: string
  category: string
  principleIds: number[]
  pros: WeightedItemInput[]
  cons: WeightedItemInput[]
  conclusion: string
  reason: string
  aiAdvice: string | null
  includeExperiments?: boolean
  clarifications?: {question:string;answer:string}[]
  experiment?: {hypothesis:string;expectedResult:string;reviewDueAt:number}
}): number {
  const principleIds = [...new Set(d.principleIds)]
  const eligible = decisionPrinciples(allPrinciples(), d.includeExperiments===true)
  const selected = principleIds.map((id) => eligible.find((p)=>p.id===id))
  if (selected.some((p)=>!p)) throw new Error('依据原则不存在、已归档或未获准用于决策，请重新选择')
  const capturedAt = Date.now()
  const basis = {version:1,capturedAt,question:d.question,category:d.category,conclusion:d.conclusion,reason:d.reason,pros:d.pros,cons:d.cons,aiAdvice:d.aiAdvice,
    principles:selected,clarifications:d.clarifications ?? []}
  db.exec('BEGIN')
  try {
    const info = db
      .prepare(
        'INSERT INTO decisions (question, category, principle_ids, pros, cons, conclusion, reason, ai_advice, created_at, basis_json, experiment_status, hypothesis, expected_result, review_due_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        d.question,
        d.category,
        JSON.stringify(principleIds),
        JSON.stringify(d.pros),
        JSON.stringify(d.cons),
        d.conclusion,
        d.reason,
        d.aiAdvice,
        capturedAt,
        JSON.stringify(basis),
        d.experiment ? 'experiment' : 'none',
        d.experiment?.hypothesis ?? '',
        d.experiment?.expectedResult ?? '',
        d.experiment?.reviewDueAt ?? null,
      )
    const bump = db.prepare('UPDATE principles SET usage_count = usage_count + 1 WHERE id = ?')
    for (const pid of principleIds) bump.run(pid)
    db.exec('COMMIT')
    return Number(info.lastInsertRowid)
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

export function updateDecisionExperiment(d: {
  id: number
  experimentStatus: DecisionRow['experimentStatus']
  hypothesis: string
  expectedResult: string
  actualResult: string
  reviewDueAt: number | null
  aiConclusion: string
  actionId: number | null
  processReview?: string
  outcomeFactors?: string
}) {
  db.prepare(
    `UPDATE decisions SET experiment_status = ?, hypothesis = ?, expected_result = ?, actual_result = ?,
     review_due_at = ?, ai_conclusion = ?, action_id = ?, process_review = COALESCE(?, process_review), outcome_factors = COALESCE(?, outcome_factors), updated_at = ? WHERE id = ?`,
  ).run(
    d.experimentStatus,
    d.hypothesis,
    d.expectedResult,
    d.actualResult,
    d.reviewDueAt,
    d.aiConclusion,
    d.actionId,
    d.processReview ?? null,
    d.outcomeFactors ?? null,
    Date.now(),
    d.id,
  )
}

/** 生肖画像按天 upsert：同一天重新分析直接覆盖旧结论 */
export function upsertPortrait(p: { day: string; zodiac: number; evaluation: string; reason: string }) {
  db.prepare(
    `INSERT INTO zodiac_portraits (day, zodiac, evaluation, reason, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(day) DO UPDATE SET
       zodiac = excluded.zodiac, evaluation = excluded.evaluation, reason = excluded.reason`,
  ).run(p.day, p.zodiac, p.evaluation, p.reason, Date.now())
}

export function insertMbtiSnapshot(p: Omit<MbtiSnapshotRow, 'id' | 'createdAt'>): number {
  const info = db
    .prepare(
      `INSERT INTO mbti_snapshots (
        mbti_type, target_type, axes_json, summary, evidence_json,
        principle_changes_json, decision_changes_json, recommendations_json, confidence, self_report_id,
        source_principles, source_decisions, created_at, source_fingerprint, source_evidence_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      p.type,
      p.targetType,
      JSON.stringify(p.axes),
      p.summary,
      JSON.stringify(p.evidence),
      JSON.stringify(p.principleChanges),
      JSON.stringify(p.decisionChanges),
      JSON.stringify(p.recommendations),
      p.confidence,
      p.selfReportId,
      p.sourcePrinciples,
      p.sourceDecisions,
      Date.now(),
      p.sourceFingerprint,
      JSON.stringify(p.sourceEvidence),
    )
  return Number(info.lastInsertRowid)
}

export function logMessage(sessionId: string, role: string, content: string): number {
  const info = db
    .prepare('INSERT INTO messages (session_id, role, content, created_at) VALUES (?, ?, ?, ?)')
    .run(sessionId, role, content, Date.now())
  return Number(info.lastInsertRowid)
}

export function logToolCall(
  messageId: number | null,
  name: string,
  args: unknown,
  result: unknown,
  ok: boolean,
) {
  db.prepare(
    'INSERT INTO tool_calls (message_id, name, args, result, ok, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    messageId,
    name,
    JSON.stringify(args ?? {}),
    JSON.stringify(result ?? null).slice(0, 8000),
    ok ? 1 : 0,
    Date.now(),
  )
}

export function recentMessages(sessionId: string, limit = 20) {
  return db
    .prepare('SELECT role, content FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT ?')
    .all(sessionId, limit)
    .map((r) => plain<{ role: string; content: string }>(r))
    .reverse()
}

/* ---------- 首次启动种子数据 ---------- */

const SEED_PRINCIPLES: [string, string][] = [
  ['48 小时冷静期：超过 ¥500 的非必需消费，先放购物车 48 小时再决定', '消费'],
  ['买体验不买物件：同样的钱，优先花在体验和成长上', '消费'],
  ['先完成再完美：先做出 60 分的版本，再迭代到 90 分', '工作'],
  ['两分钟原则：两分钟内能做完的事，立刻去做', '工作'],
  ['要事第一：每天先做最重要的那件事，再做别的', '工作'],
  ['不勉强答应：答应之前先想——如果这件事很麻烦，我还愿意吗', '人际'],
  ['当面沟通：重要的事尽量当面或语音说，少打字猜情绪', '人际'],
  ['深夜不决策：晚上 11 点后不做重要决定、不发重要消息', '健康'],
  ['睡一觉再定：重大决定过一夜再确认一次', '通用'],
  ['可逆快定，不可逆慢定：能反悔的决定快点做，不能反悔的慢慢做', '通用'],
  ['输出倒逼输入：学完东西就写下来或讲给别人听', '学习'],
]

/** 全新安装时给一份示例原则，已有数据则不动作 */
function seedIfEmpty() {
  const n = (db.prepare('SELECT COUNT(*) AS n FROM principles').get() as { n: number }).n
  if (n > 0) return
  const ins = db.prepare(
    'INSERT INTO principles (title, category, note, usage_count, created_at) VALUES (?, ?, NULL, 0, ?)',
  )
  const now = Date.now()
  for (const [title, category] of SEED_PRINCIPLES) ins.run(title, category, now)
}
seedIfEmpty()

/* ---------- /api/write：页面写操作统一入口 ---------- */

export type WriteOp =
  | {
      kind: 'principle.add'
      title: string
      category?: string
      note?: string
      triggerText?: string
      actionText?: string
      boundaryText?: string
      evidenceText?: string
      successCriteria?: string
      lifecycleStatus?: PrincipleRow['lifecycleStatus']
      reviewDueAt?: number | null
      aiConclusion?: string
    }
  | {
      kind: 'principle.update'
      id: number
      title: string
      category?: string
      note?: string
      triggerText?: string
      actionText?: string
      boundaryText?: string
      evidenceText?: string
      successCriteria?: string
      lifecycleStatus?: PrincipleRow['lifecycleStatus']
      reviewDueAt?: number | null
      aiConclusion?: string
    }
  | { kind: 'principle.delete'; id: number }
  | {
      kind: 'principle.exception.add'
      principleAId: number
      principleBId: number
      contextText: string
      priorityPrincipleId: number
      reviewDueAt?: number | null
    }
  | { kind: 'principle.exception.archive'; id: number }
  | { kind: 'project.add'; title: string; objective?: string; why?: string; expectedFruit?: string; dueAt?: number | null }
  | {
      kind: 'project.update'
      id: number
      title: string
      objective?: string
      why?: string
      expectedFruit?: string
      status?: ProjectRow['status']
      dueAt?: number | null
    }
  | { kind: 'project.archive'; id: number }
  /** 人生大树「种一根新分枝」：建项目 + 可选的第一步行动，一次落库 */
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
      energy?: string
      context?: string
      projectId?: number | null
      parentId?: number | null
      dependsOnIds?: number[]
      dueAt?: number | null
      repeatRule?: string
      today?: boolean
      notes?: string
    }
  | { kind: 'action.complete'; id: number }
  | { kind: 'action.status'; id: number; status: ActionRow['status'] }
  | {
      kind: 'action.update'
      id: number
      title: string
      priority?: number
      minutes?: number
      energy?: string
      context?: string
      projectId?: number | null
      parentId?: number | null
      dependsOnIds?: number[]
      dueAt?: number | null
      repeatRule?: string
      today?: boolean
      notes?: string
    }
  | { kind: 'action.defer'; id: number; dueAt?: number | null }
  | { kind: 'action.delete'; id: number }
  | { kind: 'checkin.upsert'; day: string; mood: number; energy: number; note?: string }
  | {
      kind: 'decision.add'
      question: string
      category?: string
      principleIds?: number[]
      pros?: WeightedItemInput[]
      cons?: WeightedItemInput[]
      conclusion: string
      reason?: string
      aiAdvice?: string
      includeExperiments?: boolean
      clarifications?: {question:string;answer:string}[]
      experiment?: {hypothesis:string;expectedResult:string;reviewDueAt:number}
    }
  | { kind: 'decision.delete'; id: number }
  | {
      kind: 'decision.experiment.update'
      id: number
      experimentStatus?: DecisionRow['experimentStatus']
      hypothesis?: string
      expectedResult?: string
      actualResult?: string
      reviewDueAt?: number | null
      aiConclusion?: string
      actionId?: number | null
      processReview?: string
      outcomeFactors?: string
    }
  | { kind: 'portrait.save'; day: string; zodiac: number; evaluation: string; reason: string }
  | { kind: 'mbti.self_report'; mbtiType: string; note?: string }
  | {
      kind: 'mbti.save'
      mbtiType: string
      targetType: string
      axes: { E: number; S: number; T: number; J: number }
      summary: string
      evidence: string[]
      principleChanges: string[]
      decisionChanges: string[]
      recommendations?: MbtiRecommendation[]
      confidence?: number
      selfReportId?: number | null
      sourcePrinciples: number
      sourceDecisions: number
      sourceFingerprint?: string
      sourceEvidence?: SourceEvidence[]
    }
  /**
   * 人生大树的轻量附属信息（树的本体由 projects/actions/principles/decisions 投影）：
   * 种子（人生方向）+ 各类根系扎实度的手动校准。data 形状为 { seed, rootOverrides }。
   */
  | { kind: 'life_tree.save'; data: unknown }

const WRITE_CATEGORIES = ['消费', '工作', '人际', '健康', '学习', '通用']

/** 画像文本上限：AI 输出可能被 prompt 外的内容撑长，落库前截断 */
const PORTRAIT_TEXT_MAX = 800

function wStr(v: unknown, fallback = ''): string {
  return typeof v === 'string' && v.trim() ? v.trim() : fallback
}

function wInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(v))
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function wId(v: unknown): number {
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) throw new Error('缺少有效的 id')
  return n
}

function wCategory(v: unknown): string {
  const s = wStr(v)
  return WRITE_CATEGORIES.includes(s) ? s : '通用'
}

function wWeighted(v: unknown): WeightedItemInput[] {
  if (!Array.isArray(v)) return []
  return v
    .map((it) => ({ text: wStr((it as WeightedItemInput)?.text), weight: wInt((it as WeightedItemInput)?.weight, 1, 5, 3) }))
    .filter((it) => it.text)
    .slice(0, 20)
}

function wStrings(v: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(v)) return []
  return v
    .map((item) => wStr(item).slice(0, maxLength))
    .filter(Boolean)
    .slice(0, maxItems)
}

function wOptionalTime(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  if (!Number.isInteger(n) || n < 0 || n > 4102444800000) throw new Error('日期无效')
  return n
}

function wOptionalId(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  return wId(v)
}

function wIds(v: unknown, maxItems = 50): number[] {
  if (!Array.isArray(v)) return []
  return [...new Set(v.map(wId))].slice(0, maxItems)
}

function wLifecycle(v: unknown): PrincipleRow['lifecycleStatus'] {
  const raw = wStr(v, 'formal')
  return (['draft', 'experiment', 'formal', 'archived'] as string[]).includes(raw)
    ? raw as PrincipleRow['lifecycleStatus']
    : 'formal'
}

function wProjectStatus(v: unknown): ProjectRow['status'] {
  const raw = wStr(v, 'active')
  return (['active', 'paused', 'completed', 'archived'] as string[]).includes(raw)
    ? raw as ProjectRow['status']
    : 'active'
}

function wActionStatus(v: unknown): ActionRow['status'] {
  const raw = wStr(v, 'todo')
  return (['todo', 'in_progress', 'blocked', 'done', 'abandoned'] as string[]).includes(raw)
    ? raw as ActionRow['status']
    : 'todo'
}

function wExperimentStatus(v: unknown): DecisionRow['experimentStatus'] {
  const raw = wStr(v, 'none')
  return (['none', 'draft', 'experiment', 'reviewed'] as string[]).includes(raw)
    ? raw as DecisionRow['experimentStatus']
    : 'none'
}

function wRecommendations(v: unknown): MbtiRecommendation[] {
  if (!Array.isArray(v)) return []
  return v
    .map((item): MbtiRecommendation | null => {
      if (!item || typeof item !== 'object') return null
      const raw = item as Partial<MbtiRecommendation>
      const kind = raw.kind === 'principle' || raw.kind === 'decision' ? raw.kind : null
      const title = wStr(raw.title).slice(0, 120)
      const detail = wStr(raw.detail).slice(0, 400)
      if (!kind || !title || !detail) return null
      return {
        kind,
        title,
        detail,
        evidence: wStrings(raw.evidence, 4, 180),
        reviewDays: wInt(raw.reviewDays, 3, 90, 14),
      }
    })
    .filter((item): item is MbtiRecommendation => item !== null)
    .slice(0, 2)
}

/** 应用一次页面写操作。全部参数在这里校验，是 HTTP 入口的唯一边界。 */
export interface ApplyWriteResult {
  /** project.sprout 新建枝条的项目 id，供前端播放生长动画 */
  projectId?: number
}

export function applyWrite(op: WriteOp): ApplyWriteResult | void {
  switch (op.kind) {
    case 'principle.add': {
      const title = wStr(op.title)
      if (!title) throw new Error('原则内容不能为空')
      insertPrinciple({
        title,
        category: wCategory(op.category),
        note: wStr(op.note) || null,
        triggerText: wStr(op.triggerText).slice(0, 300),
        actionText: wStr(op.actionText).slice(0, 300),
        boundaryText: wStr(op.boundaryText).slice(0, 300),
        evidenceText: wStr(op.evidenceText).slice(0, 600),
        successCriteria: wStr(op.successCriteria).slice(0, 300),
        lifecycleStatus: wLifecycle(op.lifecycleStatus),
        reviewDueAt: wOptionalTime(op.reviewDueAt),
        aiConclusion: wStr(op.aiConclusion).slice(0, 400),
      })
      return
    }
    case 'principle.update': {
      const title = wStr(op.title)
      if (!title) throw new Error('原则内容不能为空')
      updatePrinciple({
        id: wId(op.id),
        title,
        category: wCategory(op.category),
        note: wStr(op.note) || null,
        triggerText: wStr(op.triggerText).slice(0, 300),
        actionText: wStr(op.actionText).slice(0, 300),
        boundaryText: wStr(op.boundaryText).slice(0, 300),
        evidenceText: wStr(op.evidenceText).slice(0, 600),
        successCriteria: wStr(op.successCriteria).slice(0, 300),
        lifecycleStatus: wLifecycle(op.lifecycleStatus),
        reviewDueAt: wOptionalTime(op.reviewDueAt),
        aiConclusion: wStr(op.aiConclusion).slice(0, 400),
      })
      return
    }
    case 'principle.delete':
      deletePrinciple(wId(op.id))
      return
    case 'principle.exception.add': {
      const contextText = wStr(op.contextText).slice(0, 500)
      if (!contextText) throw new Error('请写明这次冲突例外只适用的场景')
      addPrincipleException({
        principleAId: wId(op.principleAId),
        principleBId: wId(op.principleBId),
        contextText,
        priorityPrincipleId: wId(op.priorityPrincipleId),
        reviewDueAt: wOptionalTime(op.reviewDueAt),
      })
      return
    }
    case 'principle.exception.archive':
      archivePrincipleException(wId(op.id))
      return
    case 'project.add': {
      const title = wStr(op.title).slice(0, 140)
      if (!title) throw new Error('项目标题不能为空')
      const projectId = insertProject({
        title,
        objective: wStr(op.objective).slice(0, 500),
        why: wStr(op.why).slice(0, 200),
        expectedFruit: wStr(op.expectedFruit).slice(0, 120),
        dueAt: wOptionalTime(op.dueAt),
      })
      return { projectId }
    }
    case 'project.sprout': {
      const title = wStr(op.title).slice(0, 140)
      if (!title) throw new Error('分枝名称不能为空')
      const projectId = insertProject({
        title,
        objective: wStr(op.objective).slice(0, 500),
        why: wStr(op.why).slice(0, 200),
        expectedFruit: wStr(op.expectedFruit).slice(0, 120),
        dueAt: null,
      })
      const firstActionTitle = wStr(op.firstActionTitle).slice(0, 140)
      if (firstActionTitle) {
        insertAction({ title: firstActionTitle, priority: 1, minutes: 30, energy: '中', context: '任意', projectId })
      }
      return { projectId }
    }
    case 'project.update': {
      const title = wStr(op.title).slice(0, 140)
      if (!title) throw new Error('项目标题不能为空')
      updateProject({
        id: wId(op.id),
        title,
        objective: wStr(op.objective).slice(0, 500),
        why: typeof op.why === 'string' ? wStr(op.why).slice(0, 200) : null,
        expectedFruit: typeof op.expectedFruit === 'string' ? wStr(op.expectedFruit).slice(0, 120) : null,
        status: wProjectStatus(op.status),
        dueAt: wOptionalTime(op.dueAt),
      })
      return
    }
    case 'project.archive':
      archiveProject(wId(op.id))
      return
    case 'action.add': {
      const title = wStr(op.title)
      if (!title) throw new Error('行动标题不能为空')
      insertAction({
        title,
        priority: wInt(op.priority, 1, 3, 1),
        minutes: wInt(op.minutes, 5, 480, 30),
        energy: ['低', '中', '高'].includes(wStr(op.energy)) ? wStr(op.energy) : '中',
        context: ['任意', '家', '公司'].includes(wStr(op.context)) ? wStr(op.context) : '任意',
        projectId: wOptionalId(op.projectId),
        parentId: wOptionalId(op.parentId),
        dependsOnIds: wIds(op.dependsOnIds),
        dueAt: wOptionalTime(op.dueAt),
        repeatRule: ['none', 'daily', 'weekly', 'monthly'].includes(wStr(op.repeatRule)) ? wStr(op.repeatRule) : 'none',
        today: op.today === true,
        notes: wStr(op.notes).slice(0, 1000),
      })
      return
    }
    case 'action.complete':
      completeAction(wId(op.id))
      return
    case 'action.status':
      setActionStatus(wId(op.id), wActionStatus(op.status))
      return
    case 'action.update': {
      const title = wStr(op.title)
      if (!title) throw new Error('行动标题不能为空')
      const id = wId(op.id)
      const dependencies = wIds(op.dependsOnIds).filter((dependencyId) => dependencyId !== id)
      updateActionPlan({
        id,
        title,
        priority: wInt(op.priority, 1, 3, 1),
        minutes: wInt(op.minutes, 5, 480, 30),
        energy: ['低', '中', '高'].includes(wStr(op.energy)) ? wStr(op.energy) : '中',
        context: ['任意', '家', '公司'].includes(wStr(op.context)) ? wStr(op.context) : '任意',
        projectId: wOptionalId(op.projectId),
        parentId: wOptionalId(op.parentId),
        dependsOnIds: dependencies,
        dueAt: wOptionalTime(op.dueAt),
        repeatRule: ['none', 'daily', 'weekly', 'monthly'].includes(wStr(op.repeatRule)) ? wStr(op.repeatRule) : 'none',
        today: op.today === true,
        notes: wStr(op.notes).slice(0, 1000),
      })
      return
    }
    case 'action.defer':
      deferAction(wId(op.id), wOptionalTime(op.dueAt))
      return
    case 'action.delete':
      deleteAction(wId(op.id))
      return
    case 'checkin.upsert': {
      const day = wStr(op.day)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('日期格式应为 YYYY-MM-DD')
      upsertCheckin(day, wInt(op.mood, 1, 5, 3), wInt(op.energy, 1, 5, 3), wStr(op.note) || null)
      return
    }
    case 'decision.add': {
      const question = wStr(op.question)
      if (!question) throw new Error('决策问题不能为空')
      insertDecisionFull({
        question,
        category: wCategory(op.category),
        principleIds: Array.isArray(op.principleIds) ? op.principleIds.map(wId).slice(0, 50) : [],
        pros: wWeighted(op.pros),
        cons: wWeighted(op.cons),
        conclusion: wStr(op.conclusion) === '不做' ? '不做' : '做',
        reason: wStr(op.reason),
        aiAdvice: wStr(op.aiAdvice) || null,
        includeExperiments: op.includeExperiments===true,
        clarifications: Array.isArray(op.clarifications) ? op.clarifications.slice(0,12).map((q)=>({question:wStr(q?.question).slice(0,300),answer:wStr(q?.answer).slice(0,2000)})) : [],
        experiment: op.experiment ? {hypothesis:wStr(op.experiment.hypothesis).slice(0,500),expectedResult:wStr(op.experiment.expectedResult).slice(0,500),reviewDueAt:wOptionalTime(op.experiment.reviewDueAt) ?? Date.now()+7*86400000} : undefined,
      })
      return
    }
    case 'decision.delete':
      deleteDecision(wId(op.id))
      return
    case 'decision.experiment.update':
      updateDecisionExperiment({
        id: wId(op.id),
        experimentStatus: wExperimentStatus(op.experimentStatus),
        hypothesis: wStr(op.hypothesis).slice(0, 500),
        expectedResult: wStr(op.expectedResult).slice(0, 500),
        actualResult: wStr(op.actualResult).slice(0, 800),
        reviewDueAt: wOptionalTime(op.reviewDueAt),
        aiConclusion: wStr(op.aiConclusion).slice(0, 500),
        actionId: wOptionalId(op.actionId),
        processReview: typeof op.processReview==='string' ? op.processReview.slice(0,1000) : undefined,
        outcomeFactors: typeof op.outcomeFactors==='string' ? op.outcomeFactors.slice(0,1000) : undefined,
      })
      return
    case 'portrait.save': {
      const day = wStr(op.day)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('日期格式应为 YYYY-MM-DD')
      const zodiac = Number(op.zodiac)
      if (!Number.isInteger(zodiac) || zodiac < 1 || zodiac > 12) throw new Error('生肖编号应为 1-12 的整数')
      const evaluation = wStr(op.evaluation).slice(0, PORTRAIT_TEXT_MAX)
      const reason = wStr(op.reason).slice(0, PORTRAIT_TEXT_MAX)
      if (!evaluation) throw new Error('今日评价不能为空')
      if (!reason) throw new Error('生肖理由不能为空')
      upsertPortrait({ day, zodiac, evaluation, reason })
      return
    }
    case 'mbti.self_report': {
      const type = wStr(op.mbtiType).toUpperCase()
      if (!/^[EI][SN][TF][JP]$/.test(type)) throw new Error('MBTI 类型格式无效')
      insertMbtiSelfReport({ mbtiType: type, note: wStr(op.note).slice(0, 400) })
      return
    }
    case 'mbti.save': {
      const type = wStr(op.mbtiType).toUpperCase()
      const targetType = wStr(op.targetType).toUpperCase()
      if (!/^[EI][SN][TF][JP]$/.test(type) || !/^[EI][SN][TF][JP]$/.test(targetType)) {
        throw new Error('MBTI 类型格式无效')
      }
      const summary = wStr(op.summary).slice(0, 400)
      if (!summary) throw new Error('人格快照摘要不能为空')
      const principles=allPrinciples()
      const decisions=allDecisions()
      const report=allMbtiSelfReports()[0]
      const sourceFingerprint=mbtiSourceFingerprint(principles,decisions,report)
      if (!report || op.selfReportId!==report.id || op.sourceFingerprint!==sourceFingerprint) throw new Error('分析期间来源或人格自述发生变化，请重新分析')
      const sourceEvidence=normalizeSourceEvidence(op.sourceEvidence,principles,decisions)
      insertMbtiSnapshot({
        type,
        targetType,
        axes: {
          E: wInt(op.axes?.E, 0, 100, 50),
          S: wInt(op.axes?.S, 0, 100, 50),
          T: wInt(op.axes?.T, 0, 100, 50),
          J: wInt(op.axes?.J, 0, 100, 50),
        },
        summary,
        sourceFingerprint,
        sourceEvidence,
        evidence: wStrings(op.evidence, 6, 220),
        principleChanges: wStrings(op.principleChanges, 5, 220),
        decisionChanges: wStrings(op.decisionChanges, 5, 220),
        recommendations: wRecommendations(op.recommendations),
        confidence: wInt(op.confidence, 0, 100, 0),
        selfReportId: wOptionalId(op.selfReportId),
        sourcePrinciples: mbtiSources(principles,decisions).principles.length,
        sourceDecisions: mbtiSources(principles,decisions).decisions.length,
      })
      return
    }
    case 'life_tree.save': {
      const doc = op.data
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('人生树数据结构不完整')
      const d = doc as Record<string, unknown>
      const seed = d.seed
      if (!seed || typeof seed !== 'object') throw new Error('种子数据不完整')
      const seedObj = seed as Record<string, unknown>
      if (typeof seedObj.title !== 'string' || !seedObj.title.trim() || typeof seedObj.description !== 'string') {
        throw new Error('种子标题不能为空')
      }
      const overrides: Record<string, number> = {}
      if (d.rootOverrides !== undefined && d.rootOverrides !== null) {
        if (typeof d.rootOverrides !== 'object' || Array.isArray(d.rootOverrides)) throw new Error('根系校准数据不完整')
        for (const [key, value] of Object.entries(d.rootOverrides as Record<string, unknown>)) {
          if (typeof key !== 'string' || key.length > 20) throw new Error('根系分类不合法')
          const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : -1
          if (n < 0 || n > 100) throw new Error('根系扎实度应在 0-100 之间')
          overrides[key] = n
        }
      }
      // 指导书（可选）：逐字段白名单清洗，AI 输出不可信任
      let guidebook: unknown = null
      if (d.guidebook !== undefined && d.guidebook !== null) {
        if (typeof d.guidebook !== 'object' || Array.isArray(d.guidebook)) throw new Error('种植指导书数据不完整')
        const g = d.guidebook as Record<string, unknown>
        const gStr = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '')
        const species = gStr(g.species, 40).trim()
        const identity = gStr(g.identity, 700).trim()
        if (!species || !identity) throw new Error('种植指导书内容不完整')

        const tips: unknown[] = []
        const rawTips = Array.isArray(g.branchTips) ? (g.branchTips as unknown[]).slice(0, 3) : []
        for (const raw of rawTips) {
          if (!raw || typeof raw !== 'object') continue
          const t = raw as Record<string, unknown>
          const name = gStr(t.name, 20).trim()
          if (!name) continue
          tips.push({
            name,
            description: gStr(t.description, 140).trim(),
            why: gStr(t.why, 180).trim(),
            expectedFruit: gStr(t.expectedFruit, 120).trim(),
            firstLeaf: gStr(t.firstLeaf, 120).trim(),
          })
        }
        const rawQuestions = Array.isArray(g.questions) ? (g.questions as unknown[]).slice(0, 3) : []
        const questions = rawQuestions.map((q) => (typeof q === 'string' ? q.slice(0, 140).trim() : '')).filter(Boolean)

        guidebook = {
          generatedAt: typeof g.generatedAt === 'number' ? g.generatedAt : Date.now(),
          source: g.source === 'template' ? 'template' : 'ai',
          seedTitle: gStr(g.seedTitle, 80).trim(),
          species,
          identity,
          soil: gStr(g.soil, 700).trim(),
          watering: gStr(g.watering, 500).trim(),
          bloom: gStr(g.bloom, 500).trim(),
          branchTips: tips,
          questions,
        }
      }

      const clean = {
        seed: {
          title: seedObj.title.trim().slice(0, 80),
          description: String(seedObj.description ?? '').slice(0, 300),
          createdAt: typeof seedObj.createdAt === 'number' ? seedObj.createdAt : Date.now(),
        },
        rootOverrides: overrides,
        guidebook,
      }
      const dataJson = JSON.stringify(clean)
      if (dataJson.length > 100_000) throw new Error('人生树数据过大')
      saveLifeTreeDoc(dataJson)
      return
    }
    default:
      throw new Error(`未知写操作 ${(op as { kind: string }).kind}`)
  }
}
