import { useState } from 'react'
import { dayStr, type Action } from '../db'
import { useServerState, write, type ServerState } from '../api'
import { aiChatJson, isAiConfigured } from '../ai'
import DependencyGraph from './DependencyGraph'
import GanttChart from './GanttChart'

/**
 * 任务拆解树：总任务 → 子任务（缩进表达层级），行内支持
 * 加子任务 / 改标题优先级截止日 / 删除 / 完成；依赖用前置标签展示。
 * 数据字段（parentId/dependsOnIds/dueAt）后端早已支持，这里只做可视化与编辑。
 */

type AddTarget = { kind: 'root'; projectId: number | null } | { kind: 'child'; parentId: number }
type DraftItem = { title: string; priority: number; added: boolean }

const AI_BREAKDOWN_SYSTEM = `你是任务拆解助手。用户给一个总任务，请按「完成它需要先做哪几步」给出 3-6 个具体、可执行、有先后的子任务。
只输出 JSON，不要解释：{"subtasks":[{"title":"具体动作","priority":1到3,"dueDays":数字或0}]}。
优先级 3 最高；dueDays 表示建议在几天后做，不确定填 0。全部用中文。`

const AI_ORCHESTRATE_SYSTEM = `你是任务编排助手。用户会给你一个项目中已经存在的若干任务（含 id、标题、状态、parentId 父任务）。
请按「完成它们的真实先后逻辑」为每个任务指定前置任务 dependsOnIds（必须先完成的任务 id），形成有向无环图。

规则：
- 只输出 JSON：{"plan":[{"id":数字,"dependsOnIds":[前置id,...]}]}
- 最先要做的任务 dependsOnIds 为空；链式流程中每步通常只有 1 个前置；真正可并行的任务才共享前置。
- 严禁循环依赖；dependsOnIds 中不能包含任务自己；只能引用给出的 id。
- 父任务与子任务之间不要互相设依赖；只编排真正的工作先后。
- 与其他任务无关的（如泛读论文）dependsOnIds 留空。
全部用中文理解，输出纯 JSON。`

/** Kahn 拓扑校验：返回拓扑顺序；有环、无效 id、自依赖则抛错 */
function topoOrder(validIds: Set<number>, edges: Map<number, number[]>): number[] {
  const indeg = new Map<number, number>()
  validIds.forEach((id) => indeg.set(id, 0))
  for (const [id, deps] of edges) {
    if (!validIds.has(id)) throw new Error('编排结果含无效任务 id：' + id)
    for (const d of deps) {
      if (!validIds.has(d)) throw new Error('编排结果引用了不存在的前置：' + d)
      if (d === id) throw new Error('任务不能把自己设为前置')
      indeg.set(id, (indeg.get(id) ?? 0) + 1)
    }
  }
  const queue = [...indeg.entries()].filter(([, n]) => n === 0).map(([id]) => id)
  const out: number[] = []
  while (queue.length > 0) {
    const id = queue.shift()!
    out.push(id)
    for (const [tid, deps] of edges) {
      if (deps.includes(id)) {
        const n = (indeg.get(tid) ?? 0) - 1
        indeg.set(tid, n)
        if (n === 0) queue.push(tid)
      }
    }
  }
  if (out.length !== validIds.size) throw new Error('编排结果存在循环依赖，请重新生成')
  return out
}

function toDateInput(ts: number | undefined): string {
  if (!ts) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function buildGroups(state: ServerState) {
  const all = state.actions
  const byId = new Map(all.map((a) => [a.id, a]))
  const kids = new Map<number, Action[]>()
  for (const a of all) {
    if (a.parentId != null && byId.has(a.parentId)) {
      const arr = kids.get(a.parentId) ?? []
      arr.push(a)
      kids.set(a.parentId, arr)
    }
  }
  const rootsOf = (projectId: number | null) =>
    all.filter((a) => a.projectId === projectId && (a.parentId == null || !byId.has(a.parentId)))
  return { byId, kids, rootsOf }
}

function AddForm({ target, onDone }: { target: AddTarget; onDone: () => void }) {
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState(2)
  const [dueDay, setDueDay] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const t = title.trim()
    if (!t || busy) return
    setBusy(true)
    try {
      await write({
        kind: 'action.add',
        title: t,
        priority,
        parentId: target.kind === 'child' ? target.parentId : undefined,
        projectId: target.kind === 'root' ? target.projectId ?? undefined : undefined,
        dueAt: dueDay ? new Date(`${dueDay}T09:00:00`).getTime() : undefined,
        today: false,
      })
      onDone()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="tt-form">
      <input
        autoFocus
        value={title}
        placeholder={target.kind === 'child' ? '子任务内容…' : '总任务内容…'}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void submit()}
      />
      <select value={priority} onChange={(e) => setPriority(Number(e.target.value))}>
        <option value={3}>P3 高</option>
        <option value={2}>P2 中</option>
        <option value={1}>P1 低</option>
      </select>
      <input type="date" value={dueDay} onChange={(e) => setDueDay(e.target.value)} title="截止日（可选）" />
      <button className="btn btn-sm btn-primary" disabled={!title.trim() || busy} onClick={() => void submit()}>
        {busy ? '…' : '加入'}
      </button>
      <button className="btn btn-sm" onClick={onDone}>
        取消
      </button>
    </div>
  )
}

export default function TaskTree() {
  const state = useServerState()
  const [adding, setAdding] = useState<AddTarget | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const [drafts, setDrafts] = useState<{ parentId: number; items: DraftItem[] } | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [err, setErr] = useState('')
  const [view, setView] = useState<'tree' | 'graph' | 'gantt'>('tree')
  const [orch, setOrch] = useState<{ projectId: number | null; edges: Map<number, number[]>; order: number[] } | null>(null)
  const [orchBusy, setOrchBusy] = useState<string | null>(null)
  const [applying, setApplying] = useState(false)

  if (!state) return null
  const all = state.actions
  const { byId, kids, rootsOf } = buildGroups(state)
  const projects = state.projects.filter((p) => p.status !== 'archived')

  const editSave = async (a: Action, title: string, priority: number, dueDay: string, deps: number[]) => {
    if (a.id === undefined) return
    try {
      await write({
        kind: 'action.update',
        id: a.id,
        title: title.trim() || a.title,
        priority,
        minutes: a.minutes,
        energy: a.energy,
        context: a.context,
        projectId: a.projectId,
        parentId: a.parentId,
        dependsOnIds: deps,
        dueAt: dueDay ? new Date(`${dueDay}T09:00:00`).getTime() : undefined,
        repeatRule: a.repeatRule,
        today: a.today,
        notes: a.notes,
      })
      setEditing(null)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  /** 收集 id 的全部后代 id（依赖防环：后代不能被设为前置） */
  const descendantIds = (id: number): Set<number> => {
    const out = new Set<number>()
    const walk = (pid: number) => {
      for (const c of kids.get(pid) ?? []) {
        if (c.id !== undefined && !out.has(c.id)) {
          out.add(c.id)
          walk(c.id)
        }
      }
    }
    walk(id)
    return out
  }

  /** AI 智能编排：读现有任务 → 生成前置关系 → 拓扑校验 → 出预览（不写入） */
  const orchestrate = async (projectId: number | null) => {
    setOrchBusy(String(projectId))
    setErr('')
    try {
      const tasks = all.filter((a) => (a.projectId ?? null) === projectId)
      if (tasks.length < 2) throw new Error('至少要有 2 个任务才能编排')
      const payload = tasks.map((a) => ({ id: a.id, title: a.title, status: a.status, parentId: a.parentId ?? null }))
      const out = await aiChatJson<{ plan?: unknown }>(AI_ORCHESTRATE_SYSTEM, JSON.stringify(payload))
      if (!Array.isArray(out.plan)) throw new Error('AI 没有返回有效编排，请重试')
      const edges = new Map<number, number[]>()
      for (const raw of out.plan) {
        const r = raw as { id?: unknown; dependsOnIds?: unknown }
        if (typeof r.id !== 'number') continue
        const deps = Array.isArray(r.dependsOnIds) ? r.dependsOnIds.filter((x): x is number => typeof x === 'number') : []
        edges.set(r.id, [...new Set(deps)])
      }
      const validIds = new Set(tasks.map((a) => a.id!))
      for (const id of validIds) if (!edges.has(id)) edges.set(id, []) // AI 未提及的任务按无前置处理
      const order = topoOrder(validIds, edges)
      setOrch({ projectId, edges, order })
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setOrchBusy(null)
    }
  }

  /** 用户确认预览后，批量写入变化的依赖关系 */
  const applyOrchestration = async () => {
    if (!orch) return
    setApplying(true)
    try {
      const targets = all.filter((a) => (a.projectId ?? null) === orch.projectId)
      for (const a of targets) {
        const deps = orch.edges.get(a.id!) ?? []
        const same = deps.length === a.dependsOnIds.length && deps.every((d) => a.dependsOnIds.includes(d))
        if (same) continue
        await write({
          kind: 'action.update',
          id: a.id!,
          title: a.title,
          priority: a.priority,
          minutes: a.minutes,
          energy: a.energy,
          context: a.context,
          projectId: a.projectId,
          parentId: a.parentId,
          dependsOnIds: deps,
          dueAt: a.dueAt,
          repeatRule: a.repeatRule,
          today: a.today,
          notes: a.notes,
        })
      }
      setOrch(null)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setApplying(false)
    }
  }

  const remove = (a: Action) => {
    if (a.id === undefined) return
    if ((kids.get(a.id)?.length ?? 0) > 0) {
      setErr('「' + a.title + '」下面还有子任务，请先逐个删除或移走')
      return
    }
    write({ kind: 'action.delete', id: a.id }).catch((e) => setErr(e instanceof Error ? e.message : String(e)))
  }

  /** AI 补拆：只生成草稿，逐条点「加入」才落库 */
  const aiBreakdown = async (a: Action) => {
    if (a.id === undefined) return
    setAiBusy(true)
    setErr('')
    try {
      const out = await aiChatJson<{ subtasks?: unknown }>(
        AI_BREAKDOWN_SYSTEM,
        `总任务：${a.title}${a.projectId ? `（所属项目：${projects.find((p) => p.id === a.projectId)?.title ?? ''}）` : ''}`,
      )
      const items: DraftItem[] = (Array.isArray(out.subtasks) ? out.subtasks : [])
        .map((raw) => {
          const r = raw as { title?: unknown; priority?: unknown }
          return typeof r.title === 'string' ? { title: r.title.trim(), priority: Number(r.priority) || 2, added: false } : null
        })
        .filter((x): x is DraftItem => x !== null)
        .slice(0, 6)
      if (items.length === 0) throw new Error('AI 没有给出有效子任务，请重试')
      setDrafts({ parentId: a.id, items })
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setAiBusy(false)
    }
  }

  const addDraft = async (parentId: number, item: DraftItem, index: number) => {
    const parent = byId.get(parentId)
    if (!parent) return
    await write({
      kind: 'action.add',
      title: item.title,
      priority: item.priority,
      parentId,
      projectId: parent.projectId,
      today: false,
    })
    setDrafts((d) =>
      d && d.parentId === parentId
        ? { ...d, items: d.items.map((it, i) => (i === index ? { ...it, added: true } : it)) }
        : d,
    )
  }

  const renderNode = (a: Action, depth: number): React.ReactNode => {
    const isDone = a.status === 'done'
    const deps = a.dependsOnIds.map((id) => byId.get(id)?.title).filter(Boolean) as string[]
    const overdue = !isDone && a.dueAt != null && a.dueAt < Date.now()
    return (
      <div key={a.id}>
        <div className={`tt-node${isDone ? ' is-done' : ''}`} style={{ paddingLeft: 8 + depth * 20 }}>
          {editing === a.id ? (
            <EditRow
              a={a}
              candidates={all.filter(
                (x) =>
                  x.id !== undefined &&
                  x.id !== a.id &&
                  !descendantIds(a.id!).has(x.id) &&
                  (x.projectId ?? null) === (a.projectId ?? null),
              )}
              onSave={editSave}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <>
              <span className="tt-title" title={a.title}>
                {a.title}
              </span>
              <span className={`tag tt-p${a.priority}`}>P{a.priority}</span>
              {a.dueAt != null && (
                <span className="tt-due" style={{ color: overdue ? 'var(--danger)' : undefined }}>
                  {dayStr(a.dueAt)}
                  {overdue ? ' 逾期' : ''}
                </span>
              )}
              {deps.length > 0 && <span className="tt-deps">前置：{deps.join('、')}</span>}
              <span className="tt-actions">
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setAdding({ kind: 'child', parentId: a.id! })
                    setErr('')
                  }}
                >
                  + 子任务
                </button>
                <button className="btn btn-sm" onClick={() => void aiBreakdown(a)} disabled={aiBusy || !isAiConfigured()} title={isAiConfigured() ? 'AI 按步骤拆解，草稿需你确认' : '先在设置中配置 AI'}>
                  {aiBusy ? '…' : 'AI 拆解'}
                </button>
                <button className="btn btn-sm" onClick={() => setEditing(a.id!)}>
                  改
                </button>
                {!isDone && (
                  <button className="btn btn-sm" onClick={() => a.id !== undefined && write({ kind: 'action.complete', id: a.id }).catch((e) => setErr(e instanceof Error ? e.message : String(e)))}>
                    完成
                  </button>
                )}
                <button className="btn-danger-ghost btn btn-sm" onClick={() => remove(a)}>
                  删
                </button>
              </span>
            </>
          )}
        </div>
        {drafts && drafts.parentId === a.id && (
          <div className="tt-drafts" style={{ marginLeft: 28 + depth * 20 }}>
            {drafts.items.map((item, i) => (
              <div className="tt-draft-row" key={i}>
                <span className={`tag tt-p${item.priority}`}>P{item.priority}</span>
                <span className={item.added ? 'tt-draft-added' : undefined}>{item.title}</span>
                {!item.added && (
                  <button className="btn btn-sm" onClick={() => void addDraft(a.id!, item, i)}>
                    加入
                  </button>
                )}
                {item.added && <span className="tt-draft-added">已加入 ✓</span>}
              </div>
            ))}
            <button className="btn btn-sm" onClick={() => setDrafts(null)}>
              收起草稿
            </button>
          </div>
        )}
        {adding?.kind === 'child' && adding.parentId === a.id && <AddForm target={adding} onDone={() => setAdding(null)} />}
        {(kids.get(a.id!) ?? []).map((child) => renderNode(child, depth + 1))}
      </div>
    )
  }

  const groups: { label: string; projectId: number | null }[] = [
    ...projects.map((p): { label: string; projectId: number | null } => ({ label: p.title, projectId: p.id ?? null })),
    { label: '不归属项目', projectId: null },
  ]

  return (
    <div className="tt-wrap">
      <div className="tt-tabs" role="tablist">
        <button type="button" className={`tt-tab${view === 'tree' ? ' active' : ''}`} onClick={() => setView('tree')}>
          🌳 大纲树
        </button>
        <button type="button" className={`tt-tab${view === 'graph' ? ' active' : ''}`} onClick={() => setView('graph')}>
          🔗 依赖图
        </button>
        <button type="button" className={`tt-tab${view === 'gantt' ? ' active' : ''}`} onClick={() => setView('gantt')}>
          📅 时间条
        </button>
      </div>
      {err && <div className="err">{err}</div>}

      {view === 'tree' &&
        groups.map((g) => {
          const roots = rootsOf(g.projectId)
          if (roots.length === 0 && adding?.kind !== 'root') {
            // 完全空的组：给一个明显的拆解入口，而不是一张 0/0 的死卡片
            return (
              <div className="tt-group" key={g.label}>
                <div className="tt-group-head">
                  <strong>{g.label}</strong>
                  <button className="btn btn-sm" onClick={() => setAdding({ kind: 'root', projectId: g.projectId })}>
                    + 拆解第一个任务
                  </button>
                </div>
              </div>
            )
          }
          return (
            <div className="tt-group" key={g.label}>
              <div className="tt-group-head">
                <strong>{g.label}</strong>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setAdding({ kind: 'root', projectId: g.projectId })
                    setErr('')
                  }}
                >
                  + 添加总任务
                </button>
              </div>
              {roots.map((a) => renderNode(a, 0))}
              {adding?.kind === 'root' && adding.projectId === g.projectId && <AddForm target={adding} onDone={() => setAdding(null)} />}
            </div>
          )
        })}

      {view === 'graph' &&
        groups.map((g) => {
          const gTasks = all.filter((a) => (a.projectId ?? null) === g.projectId)
          const busy = orchBusy === String(g.projectId)
          return (
            <div className="tt-group" key={g.label}>
              <div className="tt-group-head">
                <strong>{g.label}</strong>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy || gTasks.length < 2 || !isAiConfigured()}
                  title={isAiConfigured() ? 'AI 按真实先后逻辑排列现有任务，结果需你确认' : '先在设置中配置 AI'}
                  onClick={() => void orchestrate(g.projectId)}
                >
                  {busy ? '编排中…' : '✨ 智能编排'}
                </button>
              </div>
              <DependencyGraph projectId={g.projectId} />

              {orch && orch.projectId === g.projectId && (
                <div className="orch-preview">
                  <div className="orch-preview-head">编排预览 · 尚未写入</div>
                  {gTasks.some((a) => a.status === 'done' && (kids.get(a.id!) ?? []).some((c) => c.status !== 'done')) && (
                    <div className="orch-warn">⚠️ 检测到父任务已标记完成、但仍有子任务未完成（如「做实验」），编排只处理先后顺序，不会改变完成状态。</div>
                  )}
                  <ol className="orch-list">
                    {orch.order.map((id, i) => {
                      const a = byId.get(id)
                      if (!a) return null
                      const depTitles = (orch.edges.get(id) ?? []).map((d) => byId.get(d)?.title).filter(Boolean)
                      return (
                        <li key={id}>
                          <span className="orch-idx">{i + 1}</span>
                          <span className="orch-name">{a.title}</span>
                          <span className="orch-dep">{depTitles.length > 0 ? '前置：' + depTitles.join('、') : '无前置，可开始'}</span>
                        </li>
                      )
                    })}
                  </ol>
                  <div className="orch-actions">
                    <button type="button" className="btn btn-sm btn-primary" disabled={applying} onClick={() => void applyOrchestration()}>
                      {applying ? '写入中…' : '确认应用'}
                    </button>
                    <button type="button" className="btn btn-sm" disabled={applying} onClick={() => void orchestrate(g.projectId)}>
                      重新生成
                    </button>
                    <button type="button" className="btn btn-sm" disabled={applying} onClick={() => setOrch(null)}>
                      取消
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}

      {view === 'gantt' &&
        groups.map((g) => (
          <div className="tt-group" key={g.label}>
            <div className="tt-group-head">
              <strong>{g.label}</strong>
            </div>
            <GanttChart projectId={g.projectId} />
          </div>
        ))}
    </div>
  )
}

function EditRow({
  a,
  candidates,
  onSave,
  onCancel,
}: {
  a: Action
  candidates: Action[]
  onSave: (a: Action, title: string, priority: number, dueDay: string, deps: number[]) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(a.title)
  const [priority, setPriority] = useState<number>(a.priority)
  const [dueDay, setDueDay] = useState(toDateInput(a.dueAt))
  const [deps, setDeps] = useState<number[]>(a.dependsOnIds)
  const [showDeps, setShowDeps] = useState(false)
  const toggleDep = (id: number) => setDeps((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]))
  return (
    <span className="tt-edit">
      <input value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onSave(a, title, priority, dueDay, deps)} />
      <select value={priority} onChange={(e) => setPriority(Number(e.target.value))}>
        <option value={3}>P3</option>
        <option value={2}>P2</option>
        <option value={1}>P1</option>
      </select>
      <input type="date" value={dueDay} onChange={(e) => setDueDay(e.target.value)} />
      {candidates.length > 0 && (
        <span className="tt-dep-wrap">
          <button type="button" className="btn btn-sm" onClick={() => setShowDeps((s) => !s)}>
            前置 {deps.length} ▾
          </button>
          {showDeps && (
            <span className="tt-dep-picker">
              {candidates.map((c) => (
                <label key={c.id}>
                  <input type="checkbox" checked={deps.includes(c.id!)} onChange={() => toggleDep(c.id!)} />
                  {c.title}
                </label>
              ))}
            </span>
          )}
        </span>
      )}
      <button className="btn btn-sm btn-primary" onClick={() => onSave(a, title, priority, dueDay, deps)}>
        保存
      </button>
      <button className="btn btn-sm" onClick={onCancel}>
        取消
      </button>
    </span>
  )
}
