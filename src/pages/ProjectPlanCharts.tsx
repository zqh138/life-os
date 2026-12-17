import { useState } from 'react'
import { addDays, type PlanTask } from '../lib/project-plan'

type Props = { tasks: PlanTask[]; selected: string; onSelect: (key: string) => void }
const LABELS: Record<string, string> = { todo: '未开始', in_progress: '进行中', done: '完成', blocked: '阻塞', abandoned: '放弃' }

// 布局由真实依赖计算；尚未通过检查的循环草稿也能安全显示。
export function DependencyGraph({ tasks, selected, onSelect }: Props) {
  const [scale, setScale] = useState(1)
  const levels = new Map<string, number>(), pending = [...tasks]
  for (let pass = 0; pass < tasks.length && pending.length; pass++) {
    const ready = pending.filter(t => t.dependencies.every(k => levels.has(k) || !tasks.some(n => n.key === k)))
    if (!ready.length) break
    for (const t of ready) {
      levels.set(t.key, Math.max(0, ...t.dependencies.map(k => (levels.get(k) ?? -1) + 1)))
      pending.splice(pending.indexOf(t), 1)
    }
  }
  const unresolved = pending.length > 0
  const last = Math.max(0, ...levels.values())
  pending.forEach(t => levels.set(t.key, last + 1))
  const lanes = new Map<number, PlanTask[]>()
  for (const t of tasks) { const level = levels.get(t.key)!; lanes.set(level, [...(lanes.get(level) ?? []), t]) }
  const positions = new Map(tasks.map(t => [t.key, { x: 20 + levels.get(t.key)! * 245, y: 45 + lanes.get(levels.get(t.key)!)!.indexOf(t) * 114 }]))
  const width = Math.max(440, (Math.max(0, ...levels.values()) + 1) * 245)
  const height = Math.max(180, Math.max(0, ...[...lanes.values()].map(l => l.length)) * 114 + 50)
  const related = new Set([selected])
  for (let pass = 0; pass < tasks.length; pass++) for (const t of tasks) {
    if (related.has(t.key)) t.dependencies.forEach(k => related.add(k))
  }
  const descendants = new Set([selected])
  for (let pass = 0; pass < tasks.length; pass++) for (const t of tasks) if (t.dependencies.some(k => descendants.has(k))) descendants.add(t.key)
  descendants.forEach(k => related.add(k))
  const edges = tasks.flatMap(t => t.dependencies.flatMap(k => positions.has(k) ? [{ from: k, to: t.key }] : []))
  return <section className="pp-network">
    <div className="pp-section-head"><div><h2>完整项目依赖图</h2><p>{tasks.length}个任务 · {edges.length}条依赖。高亮选中任务的全部前置与后续。</p></div><label>图谱缩放<select aria-label="图谱缩放" value={scale} onChange={e => setScale(Number(e.target.value))}><option value={0.65}>65%</option><option value={1}>100%</option><option value={1.3}>130%</option></select></label></div>
    {unresolved && <p role="alert">草稿包含循环或未解依赖；检查排程会阻止启用。</p>}
    <div className="pp-chart-scroll" tabIndex={0} aria-label="完整依赖图，可横向滚动"><div style={{ width: width * scale, height: height * scale }}><div className="pp-network-canvas" style={{ width, height, transform: `scale(${scale})` }}>
      <svg width={width} height={height} aria-hidden="true"><defs><marker id="pp-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L8 4L0 8Z" fill="currentColor" /></marker></defs>{edges.map(edge => { const a = positions.get(edge.from)!, b = positions.get(edge.to)!; const x = a.x + 200, y = a.y + 42; return <path key={`${edge.from}-${edge.to}`} className={related.has(edge.from) && related.has(edge.to) ? 'highlighted' : ''} d={`M${x} ${y} C${x + 22} ${y},${b.x - 22} ${b.y + 42},${b.x - 5} ${b.y + 42}`} fill="none" stroke="currentColor" strokeWidth="1.5" markerEnd="url(#pp-arrow)" /> })}</svg>
      {[...lanes.keys()].map(level => <span className="pp-layer-title" style={{ left: 20 + level * 245 }} key={level}>依赖层 {level + 1}</span>)}
      {tasks.map(t => { const p = positions.get(t.key)!; return <button className={`pp-network-node${t.key === selected ? ' selected' : ''}${related.has(t.key) ? ' related' : ''}`} key={t.key} style={{ left: p.x, top: p.y }} aria-pressed={t.key === selected} onClick={() => onSelect(t.key)}><strong>{t.title}</strong><small>{LABELS[t.status]} · {t.minutes}分钟 · 贡献{t.weight}/100</small><small>{t.stage}</small></button> })}
    </div></div></div>
  </section>
}

export function PlanTimeline({ tasks, selected, onSelect }: Props) {
  const slots = tasks.flatMap(t => t.slots), start = slots.map(s => s.day).sort()[0], end = slots.map(s => s.day).sort().at(-1)
  if (!start || !end) return <p className="pp-inline-empty">检查排程后，这里展示每个任务的跨日时间条。</p>
  const days: string[] = []
  for (let d = start; d <= end && days.length < 367; d = addDays(d, 1)) days.push(d)
  return <section className="pp-timeline"><h2>完整时间条</h2><p>每个色块代表当天实际排入的分钟；点击任务或日期色块联动详情。工作分钟顺序不是钟点预约。</p><div className="pp-chart-scroll" tabIndex={0} aria-label="完整时间条，可横向滚动"><table><thead><tr><th>任务 / 总用时</th>{days.map(d => <th key={d}>{Number(d.slice(5, 7))}/{Number(d.slice(8))}</th>)}</tr></thead><tbody>{tasks.map(t => <tr key={t.key} className={t.key === selected ? 'selected' : ''}><th><button onClick={() => onSelect(t.key)}>{t.title}<small>{t.minutes}分钟 · {LABELS[t.status]}</small></button></th>{days.map(d => { const entries = t.slots.filter(s => s.day === d); return <td key={d}>{entries.length > 0 && <button aria-label={`${t.title}，${d}，${entries.reduce((n, s) => n + s.minutes, 0)}分钟`} onClick={() => onSelect(t.key)}>{entries.reduce((n, s) => n + s.minutes, 0)}<small>分钟</small></button>}</td> })}</tr>)}</tbody></table></div></section>
}
