import { useServerState } from '../api'
import { dayStr } from '../db'

/**
 * 甘特时间条：每行一个任务，横条按天对齐。
 * 系统只有截止日、没有"计划开始"字段，因此开始时间用启发式估算：
 * 有前置 → 取最晚前置的截止日；否则按优先级回推（P3=2天/P2=3天/P1=4天），
 * 且不早于创建时间。未设截止日的任务进「未排期」清单，不画假条。
 */

const DAY = 86400000
const DAY_W = 42
const ROW_H = 34
const NAME_W = 176
const HEADER_H = 30
const SPAN_DAYS: Record<number, number> = { 3: 2, 2: 3, 1: 4 }

function dayStart(ts: number) {
  const d = new Date(ts)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

export default function GanttChart({ projectId }: { projectId: number | null }) {
  const state = useServerState()
  if (!state) return null
  const all = state.actions
  const byId = new Map(all.map((a) => [a.id, a]))
  const actions = all.filter((a) => (a.projectId ?? null) === projectId)
  if (actions.length === 0) return <div className="empty">还没有任务，先在大纲树里拆解。</div>

  const unscheduled = actions.filter((a) => a.dueAt == null)
  const scheduled = actions
    .filter((a) => a.dueAt != null)
    .map((a) => {
      const end = dayStart(a.dueAt!)
      // 开始：最晚的已排期前置截止日；否则按优先级回推
      const depEnds = a.dependsOnIds.map((id) => byId.get(id)?.dueAt).filter((x): x is number => x != null).map(dayStart)
      let start = depEnds.length > 0 ? Math.max(...depEnds) : end - SPAN_DAYS[a.priority] * DAY
      if (start < dayStart(a.createdAt)) start = dayStart(a.createdAt)
      if (start >= end) start = end - DAY
      return { a, start, end }
    })

  if (scheduled.length === 0) {
    return (
      <div className="empty">
        这些任务都还没有截止日，无法排期。回到大纲树点「改」为任务设置截止日后，时间条才会出现。
        <div className="gantt-unscheduled">
          {unscheduled.map((a) => (
            <span className="tag" key={a.id}>
              {a.title}
            </span>
          ))}
        </div>
      </div>
    )
  }

  const today = dayStart(Date.now())
  const t0 = Math.min(...scheduled.map((s) => s.start), today) - DAY
  const t1 = Math.max(...scheduled.map((s) => s.end), today) + DAY * 2
  const days = Math.round((t1 - t0) / DAY)
  const timeW = days * DAY_W

  // 按开始时间排序行（前置自然在上）
  scheduled.sort((x, y) => x.start - y.start || y.a.priority - x.a.priority)
  const rowIndex = new Map(scheduled.map((s, i) => [s.a.id, i]))

  const xOf = (ts: number) => ((dayStart(ts) - t0) / DAY) * DAY_W
  const todayX = xOf(today)
  const now = Date.now()

  return (
    <div className="gantt-scroll">
      <div className="gantt-inner" style={{ width: NAME_W + timeW }}>
        <div className="gantt-header" style={{ height: HEADER_H }}>
          <div className="gantt-name-cell" style={{ width: NAME_W }}>
            任务
          </div>
          <div className="gantt-time-cell" style={{ width: timeW }}>
            {Array.from({ length: days }, (_, i) => {
              const t = t0 + i * DAY
              const d = new Date(t)
              const isWeekend = d.getDay() === 0 || d.getDay() === 6
              return (
                <div key={i} className={`gantt-date${isWeekend ? ' gantt-weekend' : ''}${t === today ? ' gantt-today-cell' : ''}`} style={{ width: DAY_W }}>
                  {d.getDate()}
                </div>
              )
            })}
          </div>
        </div>

        <div className="gantt-body" style={{ position: 'relative' }}>
          {/* 依赖连线 + 今日竖线覆盖层 */}
          <svg className="gantt-overlay" style={{ left: NAME_W, top: 0, width: timeW, height: scheduled.length * ROW_H }}>
            <defs>
              <marker id="gantt-arrow" markerWidth="7" markerHeight="7" refX="6" refY="2.5" orient="auto">
                <path d="M0,0 L6,2.5 L0,5 Z" fill="var(--text-3)" />
              </marker>
            </defs>
            <line x1={todayX} y1={0} x2={todayX} y2={scheduled.length * ROW_H} className="gantt-today-line" />
            {scheduled.map((s) => {
              const ri = rowIndex.get(s.a.id)!
              return s.a.dependsOnIds.map((depId) => {
                const dep = scheduled.find((x) => x.a.id === depId)
                if (!dep) return null
                const rj = rowIndex.get(depId)!
                const x1 = xOf(dep.end)
                const y1 = rj * ROW_H + ROW_H / 2
                const x2 = xOf(s.start)
                const y2 = ri * ROW_H + ROW_H / 2
                return <path key={`${depId}-${s.a.id}`} d={`M${x1},${y1} L${x1 + 8},${y1} L${x1 + 8},${y2} L${x2},${y2}`} fill="none" stroke="var(--text-3)" strokeWidth={1.2} markerEnd="url(#gantt-arrow)" />
              })
            })}
          </svg>

          {scheduled.map((s) => {
            const a = s.a
            const isDone = a.status === 'done'
            const overdue = !isDone && a.dueAt! < now
            const left = xOf(s.start)
            const width = Math.max(xOf(s.end) - left + 4, DAY_W * 0.9)
            return (
              <div className="gantt-row" key={a.id} style={{ height: ROW_H }}>
                <div className="gantt-name-cell" style={{ width: NAME_W }} title={a.title}>
                  <span className={`tag tt-p${a.priority}`}>P{a.priority}</span>
                  <span className="gantt-row-title">{a.title.length > 10 ? a.title.slice(0, 10) + '…' : a.title}</span>
                </div>
                <div className="gantt-time-cell gantt-track" style={{ width: timeW }}>
                  <div className={`gantt-bar${isDone ? ' gantt-done' : ''}${a.priority === 3 ? ' gantt-p3' : ''}${overdue ? ' gantt-overdue' : ''}`} style={{ left, width }}>
                    <span className="gantt-bar-label">{dayStr(s.end).slice(5)}</span>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
      {unscheduled.length > 0 && (
        <div className="gantt-foot">
          未排期 {unscheduled.length} 项（设置截止日后入图）：
          {unscheduled.map((a) => (
            <span className="tag" key={a.id}>
              {a.title}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
