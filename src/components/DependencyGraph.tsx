import { useServerState } from '../api'
import { dayStr, type Action } from '../db'

/**
 * 依赖流程图：同项目内按「前置 → 后续」自动分层（无前置在最左），
 * SVG 方框 + 贝塞尔箭头。完成置灰、逾期红边、P3 强调。
 * 只做可视化；编辑依赖请回大纲树视图。
 */

const COL_W = 200
const ROW_H = 62
const NODE_W = 172
const NODE_H = 46
const PAD_X = 12
const PAD_Y = 12

function dayStart(ts: number) {
  const d = new Date(ts)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** 最长路径分层：layer(a) = 0（无集合内前置）或 max(layer(dep)) + 1 */
function computeLayers(actions: Action[]) {
  const ids = new Set(actions.map((a) => a.id))
  const layerOf = new Map<number, number>()
  let changed = true
  let guard = 0
  while (changed && guard++ < actions.length + 2) {
    changed = false
    for (const a of actions) {
      if (a.id === undefined || layerOf.has(a.id)) continue
      const deps = a.dependsOnIds.filter((id) => ids.has(id))
      if (deps.every((id) => layerOf.has(id))) {
        layerOf.set(a.id, deps.length === 0 ? 0 : Math.max(...deps.map((id) => layerOf.get(id)!)) + 1)
        changed = true
      }
    }
  }
  for (const a of actions) if (a.id !== undefined && !layerOf.has(a.id)) layerOf.set(a.id, 0) // 环兜底
  return { layerOf, ids }
}

export default function DependencyGraph({ projectId }: { projectId: number | null }) {
  const state = useServerState()
  if (!state) return null
  const actions = state.actions.filter((a) => (a.projectId ?? null) === projectId)
  if (actions.length === 0) return <div className="empty">还没有任务，先在大纲树里拆解。</div>

  const byId = new Map(state.actions.map((a) => [a.id, a]))
  const { layerOf, ids } = computeLayers(actions)

  // 同层按优先级、标题排序
  const byLayer = new Map<number, Action[]>()
  for (const a of actions) {
    const l = layerOf.get(a.id!) ?? 0
    const arr = byLayer.get(l) ?? []
    arr.push(a)
    byLayer.set(l, arr)
  }
  for (const arr of byLayer.values()) arr.sort((x, y) => y.priority - x.priority || x.title.localeCompare(y.title))
  const layersSorted = [...byLayer.keys()].sort((a, b) => a - b)

  const posOf = new Map<number, { x: number; y: number }>()
  for (const l of layersSorted) {
    const arr = byLayer.get(l)!
    arr.forEach((a, i) => {
      posOf.set(a.id!, { x: PAD_X + l * COL_W, y: PAD_Y + i * ROW_H })
    })
  }

  const width = PAD_X * 2 + (layersSorted.length - 1) * COL_W + NODE_W
  const height = PAD_Y * 2 + Math.max(...[...byLayer.values()].map((arr) => arr.length)) * ROW_H - (ROW_H - NODE_H)
  const now = Date.now()

  const edges: { key: string; d: string }[] = []
  for (const a of actions) {
    const p = posOf.get(a.id!)!
    for (const depId of a.dependsOnIds) {
      if (!ids.has(depId)) continue
      const q = posOf.get(depId)!
      const x1 = q.x + NODE_W
      const y1 = q.y + NODE_H / 2
      const x2 = p.x
      const y2 = p.y + NODE_H / 2
      const dx = Math.max(40, (x2 - x1) / 2)
      edges.push({ key: `${depId}->${a.id}`, d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}` })
    }
  }

  return (
    <div className="dg-scroll">
      <svg width={width} height={height} className="dg-svg">
        <defs>
          <marker id="dg-arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto" markerUnits="strokeWidth">
            <path d="M0,0 L7,3 L0,6 Z" fill="var(--text-3)" />
          </marker>
        </defs>
        {edges.map((e) => (
          <path key={e.key} d={e.d} fill="none" stroke="var(--text-3)" strokeWidth={1.4} markerEnd="url(#dg-arrow)" />
        ))}
        {actions.map((a) => {
          const { x, y } = posOf.get(a.id!)!
          const isDone = a.status === 'done'
          const overdue = !isDone && a.dueAt != null && a.dueAt < now
          const blocked = a.dependsOnIds.some((id) => byId.get(id)?.status !== 'done')
          return (
            <g key={a.id} transform={`translate(${x},${y})`}>
              <rect
                width={NODE_W}
                height={NODE_H}
                rx={9}
                className={`dg-node${isDone ? ' dg-done' : ''}${a.priority === 3 ? ' dg-p3' : ''}${overdue ? ' dg-overdue' : ''}`}
              />
              <text x={10} y={18} className="dg-title">
                {a.title.length > 12 ? a.title.slice(0, 12) + '…' : a.title}
              </text>
              <text x={10} y={36} className="dg-meta">
                {isDone ? '✓ 已完成' : overdue ? '逾期 · ' + dayStr(dayStart(a.dueAt!)) : blocked ? '等待前置' : a.dueAt != null ? dayStr(dayStart(a.dueAt)) : '可开始'}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
