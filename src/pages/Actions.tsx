import { useEffect, useMemo, useState } from 'react'
import { dayStr, fmtTime, type Action } from '../db'
import { useServerState, write } from '../api'
import { isAiConfigured, loadAiConfig } from '../ai'
import TaskTree from '../components/TaskTree'
import { canStartAction, dueForRecommendation, energyBand } from '../lib/action-eligibility'
import { todayDay } from '../lib/project-plan'
import './Actions.css'

type AiMode = 'db' | 'web'
interface AiReco {
  mode: AiMode
  title: string
  why: string
  minutes: number
  energy: string
  existingActionId: number | null
  projectId: number | null
  sources: { title: string; url: string }[]
}

const ENERGY_RANK = { 低: 1, 中: 2, 高: 3 } as const
type Energy = keyof typeof ENERGY_RANK

const TIME_OPTIONS = [
  { value: 15, label: '15 分钟' },
  { value: 30, label: '30 分钟' },
  { value: 60, label: '1 小时' },
  { value: 120, label: '2 小时+' },
  { value: 0, label: '不限' },
]

const TIMER_PRESETS = [
  { id: 'focus', label: '专注', minutes: 25, hint: '留给眼前最重要的一件事' },
  { id: 'break', label: '休息', minutes: 5, hint: '起身喝水，给大脑换个气' },
  { id: 'deep', label: '深度专注', minutes: 50, hint: '留给需要沉下来的任务' },
] as const

type TimerPresetId = (typeof TIMER_PRESETS)[number]['id']
type TimerActionChoice = number | 'none' | null

function formatTimer(seconds: number) {
  const safe = Math.max(0, seconds)
  return {
    minutes: String(Math.floor(safe / 60)).padStart(2, '0'),
    seconds: String(safe % 60).padStart(2, '0'),
  }
}

export default function Actions() {
  const state = useServerState()
  const projects = state?.projects ?? []
  const todos = useMemo(() => (state?.actions ?? []).filter((a) => a.status === 'todo'), [state])
  const dones = useMemo(
    () =>
      (state?.actions ?? [])
        .filter((a) => a.status === 'done')
        .sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
        .slice(0, 10),
    [state],
  )
  const [opErr, setOpErr] = useState('')

  const [timeAvail, setTimeAvail] = useState(30)
  const [energyChoice, setEnergy] = useState<Energy | null>(null)
  const savedEnergy = (state?.checkins ?? []).find(c => c.day === todayDay())?.energy
  const energy = energyChoice ?? (savedEnergy != null ? energyBand(savedEnergy) : '中')
  const [context, setContext] = useState<Action['context']>('任意')

  // 新增表单
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Action['priority']>(2)
  const [minutes, setMinutes] = useState(30)
  const [aEnergy, setAEnergy] = useState<Energy>('中')
  const [aContext, setAContext] = useState<Action['context']>('任意')
  const [showForm, setShowForm] = useState(false)
  const [showTools, setShowTools] = useState(false)
  const [showProjectForm, setShowProjectForm] = useState(false)
  const [projectTitle, setProjectTitle] = useState('')
  const [projectObjective, setProjectObjective] = useState('')
  const [projectDueDay, setProjectDueDay] = useState('')
  const [actionProjectId, setActionProjectId] = useState('')
  const [actionDueDay, setActionDueDay] = useState('')
  const [actionToday, setActionToday] = useState(true)
  const [timerPresetId, setTimerPresetId] = useState<TimerPresetId>('focus')
  const [secondsLeft, setSecondsLeft] = useState(TIMER_PRESETS[0].minutes * 60)
  const [timerRunning, setTimerRunning] = useState(false)
  const [timerActionChoice, setTimerActionChoice] = useState<TimerActionChoice>(null)
  const [timerNotice, setTimerNotice] = useState('')
  const [calendarNotice, setCalendarNotice] = useState('')

  // AI 推荐（db = 只看本机数据，web = 先联网搜索）
  const [aiLoading, setAiLoading] = useState<AiMode | null>(null)
  const [aiReco, setAiReco] = useState<AiReco | null>(null)
  const [aiErr, setAiErr] = useState('')
  const [aiAdded, setAiAdded] = useState(false)

  const askAi = async (mode: AiMode) => {
    setAiLoading(mode)
    setAiErr('')
    setAiAdded(false)
    setAiReco(null)
    try {
      const res = await fetch('/api/what-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ai: loadAiConfig(),
          mode,
          minutes: timeAvail,
          energy,
          context,
        }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error((body as { error?: string } | null)?.error ?? `请求失败（HTTP ${res.status}）`)
      setAiReco(body as AiReco)
    } catch (e) {
      setAiErr(e instanceof Error ? e.message : String(e))
    } finally {
      setAiLoading(null)
    }
  }

  // 状态选择一变，旧的 AI 推荐就不再贴合，清掉
  useEffect(() => {
    setAiReco(null)
    setAiErr('')
    setAiAdded(false)
  }, [timeAvail, energy, context])

  const addAiReco = async () => {
    if (!aiReco) return
    try {
      await write({
        kind: 'action.add',
        title: aiReco.title,
        priority: 2,
        minutes: aiReco.minutes,
        energy: aiReco.energy as Action['energy'],
        context,
        projectId: aiReco.projectId ?? undefined,
      })
      setAiAdded(true)
    } catch (e) {
      onErr(e)
    }
  }

  const reco = useMemo(() => {
    const list = todos.filter((a) => {
      if (!canStartAction(a,state?.actions ?? [],state?.projects ?? [])) return false
      if (!dueForRecommendation(state?.planner.metas.find(m => m.actionId === a.id)?.task.slots, todayDay())) return false
      if (timeAvail > 0 && a.minutes > timeAvail) return false
      if (ENERGY_RANK[a.energy] > ENERGY_RANK[energy]) return false
      if (a.context !== '任意' && context !== '任意' && a.context !== context) return false
      return true
    })
    list.sort((a, b) => b.priority - a.priority || a.minutes - b.minutes)
    return list[0]
  }, [todos, timeAvail, energy, context, state])

  const timerPreset = TIMER_PRESETS.find((preset) => preset.id === timerPresetId) ?? TIMER_PRESETS[0]
  const timerTotal = timerPreset.minutes * 60
  const timerAction =
    timerActionChoice === 'none'
      ? undefined
      : todos.find((action) => action.id === timerActionChoice) ?? (timerActionChoice === null ? reco ?? todos[0] : undefined)
  const timerActionValue = timerActionChoice === 'none' ? 'none' : String(timerAction?.id ?? 'none')
  const timerDisplay = formatTimer(secondsLeft)
  const timerProgress = Math.round(((timerTotal - secondsLeft) / timerTotal) * 100)

  useEffect(() => {
    if (!timerRunning) return
    const timer = window.setInterval(() => {
      setSecondsLeft((remaining) => {
        if (remaining <= 1) {
          window.clearInterval(timer)
          setTimerRunning(false)
          setTimerNotice('这一轮结束了。检查一下进度，需要时再手动把行动标记完成。')
          return 0
        }
        return remaining - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [timerRunning])

  const onErr = (e: unknown) => setOpErr(e instanceof Error ? e.message : String(e))

  const add = async () => {
    const t = title.trim()
    if (!t) return
    try {
      await write({
        kind: 'action.add',
        title: t,
        priority,
        minutes,
        energy: aEnergy,
        context: aContext,
        projectId: actionProjectId ? Number(actionProjectId) : undefined,
        dueAt: actionDueDay ? new Date(`${actionDueDay}T09:00:00`).getTime() : undefined,
        today: actionToday,
      })
    } catch (e) {
      onErr(e)
      return
    }
    setTitle('')
    setActionProjectId('')
    setActionDueDay('')
    setActionToday(true)
  }

  const addProject = async () => {
    const value = projectTitle.trim()
    if (!value) return
    try {
      await write({ kind: 'project.add', title: value, objective: projectObjective.trim() || undefined, dueAt: projectDueDay ? new Date(`${projectDueDay}T09:00:00`).getTime() : undefined })
      setProjectTitle(''); setProjectObjective(''); setProjectDueDay(''); setShowProjectForm(false)
    } catch (e) { onErr(e) }
  }

  const complete = (id: number | undefined) => {
    if (id !== undefined) write({ kind: 'action.complete', id }).catch(onErr)
  }

  const remove = (id: number | undefined) => {
    if (id !== undefined) write({ kind: 'action.delete', id }).catch(onErr)
  }

  const chooseTimerPreset = (id: TimerPresetId) => {
    const preset = TIMER_PRESETS.find((item) => item.id === id) ?? TIMER_PRESETS[0]
    setTimerPresetId(preset.id)
    setSecondsLeft(preset.minutes * 60)
    setTimerRunning(false)
    setTimerNotice('')
  }

  const toggleTimer = () => {
    if (secondsLeft <= 0) setSecondsLeft(timerTotal)
    setTimerRunning((running) => !running)
    setTimerNotice('')
  }

  const resetTimer = () => {
    setTimerRunning(false)
    setSecondsLeft(timerTotal)
    setTimerNotice('')
  }

  const day = todayDay()
  const plannedToday = new Map((state?.planner.metas ?? [])
    .filter(m => state?.projects.some(p => p.id === m.projectId && p.status === 'active'))
    .map(m => [m.actionId, m.task.slots.filter(s => s.day === day).reduce((sum, s) => sum + s.minutes, 0)]))
  // 一个规范行动只占一行，今日排程与推荐是同一行的标记，不再复制任务。
  const todoList = (state?.actions ?? []).filter(a => !['done', 'abandoned'].includes(a.status))
    .sort((a, b) => Number(b.id === reco?.id) - Number(a.id === reco?.id)
      || Number(b.status === 'in_progress') - Number(a.status === 'in_progress')
      || (plannedToday.get(b.id!) ?? 0) - (plannedToday.get(a.id!) ?? 0)
      || b.priority - a.priority)

  if (!state) {
    return (
      <div className="card">
        <div className="empty">正在连接本机服务… 若一直停留在此，请确认已启动（npm run dev）。</div>
      </div>
    )
  }

  return (
    <>
      {opErr && <div className="err">{opErr}</div>}
      <div className="card">
        <h3 className="card-title">现在做什么？</h3>
        <p className="card-hint">选一下你现在的状态，系统从行动池里帮你挑最合适的一件事。</p>
        <div className="pick-grid">
          <div>
            <label className="field">我有多少时间</label>
            <select value={timeAvail} onChange={(e) => setTimeAvail(Number(e.target.value))}>
              {TIME_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="field">我的精力</label>
            <select value={energy} onChange={(e) => setEnergy(e.target.value as Energy)}>
              {(['低', '中', '高'] as Energy[]).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
            {savedEnergy != null && <p className="actions-energy-source">{energyChoice == null ? '已带入今天保存的精力；可以手动调整。' : '当前为手动精力。'}{energyChoice != null && <button className="btn btn-sm btn-ghost" onClick={() => setEnergy(null)}>用今日记录</button>}</p>}
          </div>
          <div>
            <label className="field">我在哪</label>
            <select value={context} onChange={(e) => setContext(e.target.value as Action['context'])}>
              {(['任意', '家', '公司'] as Action['context'][]).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        </div>

        {reco ? (
          <p className="actions-recommendation-note">已在行动队列标出最适合现在做的一件事。</p>
        ) : (
          <div className="empty" style={{ padding: '16px 0' }}>
            当前状态下没有合适的行动——降低一点要求，或者让 AI 帮你现想一件。
          </div>
        )}

        <div className="whatnow-ai">
          <div className="whatnow-ai-head">
            <span className="whatnow-ai-kicker">✨ AI 参谋</span>
            <div className="whatnow-ai-btns">
              <button
                type="button"
                className="btn btn-sm"
                disabled={aiLoading !== null}
                onClick={() => void askAi('db')}
                title="综合种子、项目、待办、原则推荐"
              >
                {aiLoading === 'db' ? '正在翻你的数据…' : '🧠 看我的数据'}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={aiLoading !== null}
                onClick={() => void askAi('web')}
                title="联网搜索最新信息，结合你的目标推荐"
              >
                {aiLoading === 'web' ? '正在联网看看…' : '🌐 联网看看'}
              </button>
            </div>
          </div>

          {!isAiConfigured() && !aiReco && (
            <p className="whatnow-ai-hint">
              还没接 AI。
              <button
                type="button"
                className="linklike"
                onClick={() => window.dispatchEvent(new CustomEvent('life-os-nav', { detail: { page: 'settings' } }))}
              >
                去设置填 API Key
              </button>
              ，两种推荐都只会给建议，不经你确认不会写入。
            </p>
          )}

          {aiLoading && <p className="whatnow-ai-hint">{aiLoading === 'web' ? '正在搜索互联网、再结合你的目标思考…' : '正在通读你的种子、项目和行动池…'}</p>}
          {aiErr && <p className="err" style={{ margin: '8px 0 0' }}>{aiErr}</p>}

          {aiReco && (
            <div className="reco whatnow-ai-reco">
              <div className="reco-label">
                {aiReco.mode === 'web' ? '🌐 联网 + 你的数据 · 现在可以做' : '🧠 来自你的数据 · 现在可以做'}
              </div>
              <div className="reco-title">{aiReco.title}</div>
              <p className="whatnow-ai-why">{aiReco.why}</p>
              <div className="reco-meta">
                <span className="tag">约 {aiReco.minutes} 分钟</span>
                <span className="tag">精力 {aiReco.energy}</span>
                {aiReco.projectId != null && (
                  <span className="tag">
                    项目：{projects.find((p) => p.id === aiReco.projectId)?.title ?? '已归档'}
                  </span>
                )}
              </div>
              {aiReco.sources.length > 0 && (
                <div className="whatnow-ai-sources">
                  {aiReco.sources.map((s) => (
                    <a key={s.url} href={s.url} target="_blank" rel="noreferrer" title={s.url}>
                      ↗ {s.title.slice(0, 38)}
                    </a>
                  ))}
                </div>
              )}
              <div className="whatnow-ai-actions">
                {aiReco.existingActionId != null ? (
                  <button className="btn btn-primary" onClick={() => complete(aiReco.existingActionId ?? undefined)}>
                    这件我做完了
                  </button>
                ) : aiAdded ? (
                  <span className="tag tag-green">已加入行动池 ✓</span>
                ) : (
                  <button className="btn btn-primary" onClick={() => void addAiReco()}>
                    ＋ 加入行动池
                  </button>
                )}
                <button className="btn btn-sm" disabled={aiLoading !== null} onClick={() => void askAi(aiReco.mode)}>
                  换一个
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <section className="card project-hub">
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <div>
            <h3 className="card-title">我的项目</h3>
            <p className="card-hint">每天做什么、学习资料、阶段路线与任务关系，进入项目查看。</p>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => setShowProjectForm((show) => !show)}>{showProjectForm ? '收起' : '+ 新项目'}</button>
        </div>
        {showProjectForm && <div className="project-form"><input value={projectTitle} placeholder="项目名称，例如：完成毕业作品" onChange={(event) => setProjectTitle(event.target.value)} /><input value={projectObjective} placeholder="项目目标 / 里程碑（可选）" onChange={(event) => setProjectObjective(event.target.value)} /><input type="date" value={projectDueDay} onChange={(event) => setProjectDueDay(event.target.value)} /><button type="button" className="btn btn-primary" disabled={!projectTitle.trim()} onClick={() => void addProject()}>创建项目</button></div>}
        {projects.length === 0 ? <div className="empty" style={{ padding: '16px 0 2px' }}>还没有项目。单个行动也能直接放进今天队列。</div> : <div className="project-grid">{projects.filter((project) => project.status !== 'archived').map((project) => {
          const projectActions = (state?.actions ?? []).filter((action) => action.projectId === project.id)
          const completed = projectActions.filter((action) => action.status === 'done').length
          return <article className="project-card" key={project.id}><div className="project-card-top"><strong>{project.title}</strong><span className="tag">{project.status === 'active' ? '进行中' : project.status === 'paused' ? '暂停' : '已完成'}</span></div>{project.objective && <p>{project.objective}</p>}<small>{completed}/{projectActions.length} 个行动完成{project.dueAt ? ` · 截止 ${dayStr(project.dueAt)}` : ''}</small><div className="project-card-actions"><a className="btn btn-sm btn-primary" href={`#project/${project.id}`}>进入完整计划 →</a>{project.status === 'active' && project.id !== undefined && <button className="btn btn-sm" onClick={() => void write({ kind: 'project.update', id: project.id as number, title: project.title, objective: project.objective, dueAt: project.dueAt, status: 'paused' }).catch(onErr)}>暂停</button>}{project.status === 'paused' && project.id !== undefined && <button className="btn btn-sm" onClick={() => void write({ kind: 'project.update', id: project.id as number, title: project.title, objective: project.objective, dueAt: project.dueAt, status: 'active' }).catch(onErr)}>恢复</button>}{project.id !== undefined && <button className="btn btn-sm" onClick={() => void write({ kind: 'project.archive', id: project.id as number }).catch(onErr)}>归档</button>}</div></article>
        })}</div>}
      </section>

      <details className="card actions-disclosure action-timer-card">
        <summary>专注计时<span>{timerRunning ? '进行中' : `${timerPreset.minutes} 分钟`}</span></summary>
        <div className="actions-disclosure-content">
        <div className="action-timer-head">
          <div>
            <h3 className="card-title" id="action-timer-title">给这一件事留一段时间</h3>
            <p className="card-hint">{timerAction ? `本轮关联：${timerAction.title}` : '不关联行动也可以先专心一会儿。'}</p>
          </div>
          <span className={`action-timer-status${timerRunning ? ' active' : ''}`}>{timerRunning ? '进行中' : secondsLeft === 0 ? '本轮结束' : `${timerPreset.minutes} 分钟`}</span>
        </div>

        <div className="action-timer-layout">
          <div className="action-timer-core">
            <div className="action-timer-display" aria-label={`${timerPreset.label}剩余 ${timerDisplay.minutes} 分 ${timerDisplay.seconds} 秒`}>
              <span>{timerDisplay.minutes}</span>
              <i>:</i>
              <span>{timerDisplay.seconds}</span>
            </div>
            <div className="action-timer-progress" aria-hidden="true">
              <span style={{ width: `${timerProgress}%` }} />
            </div>
            <div className="action-timer-controls">
              <button type="button" className="btn btn-primary" onClick={toggleTimer}>
                {timerRunning ? '暂停' : secondsLeft === 0 ? `再来 ${timerPreset.minutes} 分钟` : '开始'}
              </button>
              <button type="button" className="btn" onClick={resetTimer}>重置</button>
            </div>
          </div>

          <div className="action-timer-side">
            <div className="action-timer-presets" role="group" aria-label="选择计时模式">
              {TIMER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={timerPreset.id === preset.id ? 'active' : ''}
                  aria-pressed={timerPreset.id === preset.id}
                  onClick={() => chooseTimerPreset(preset.id)}
                >
                  <strong>{preset.label}</strong>
                  <span>{preset.minutes} 分钟</span>
                </button>
              ))}
            </div>
            <label className="action-timer-action">
              <span>本轮关联行动</span>
              <select
                value={timerActionValue}
                onChange={(event) => setTimerActionChoice(event.target.value === 'none' ? 'none' : Number(event.target.value))}
              >
                <option value="none">不关联行动</option>
                {todos.filter((action) => action.id !== undefined).map((action) => (
                  <option key={action.id} value={action.id}>{action.title}</option>
                ))}
              </select>
            </label>
            <p className="action-timer-copy">{timerPreset.hint}。时间结束只提醒，不会自动完成行动。</p>
          </div>
        </div>
        {timerNotice && <p className="action-timer-notice" role="status">{timerNotice}</p>}
        </div>
      </details>

      <div className="card">
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <h3 className="card-title" style={{ margin: 0, flex: 1 }}>
            行动队列（未完成 {todoList.length}）
          </h3>
          <button className="btn" onClick={() => setShowForm(!showForm)}>
            {showForm ? '收起' : '+ 添加行动'}
          </button>
        </div>

        {showForm && (
          <div style={{ margin: '14px 0' }}>
            <div className="field-row">
              <div>
                <label className="field">要做什么</label>
                <input
                  type="text"
                  value={title}
                  placeholder="例如：整理本周记账"
                  onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && add()}
                />
              </div>
            </div>
            <div className="field-row" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
              <div>
                <label className="field">优先级</label>
                <select value={priority} onChange={(e) => setPriority(Number(e.target.value) as Action['priority'])}>
                  <option value={3}>3 · 高</option>
                  <option value={2}>2 · 中</option>
                  <option value={1}>1 · 低</option>
                </select>
              </div>
              <div>
                <label className="field">预计时长</label>
                <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                  <option value={15}>15 分钟</option>
                  <option value={30}>30 分钟</option>
                  <option value={60}>1 小时</option>
                  <option value={120}>2 小时+</option>
                </select>
              </div>
              <div>
                <label className="field">所需精力</label>
                <select value={aEnergy} onChange={(e) => setAEnergy(e.target.value as Energy)}>
                  {(['低', '中', '高'] as Energy[]).map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field">场景</label>
                <select value={aContext} onChange={(e) => setAContext(e.target.value as Action['context'])}>
                  {(['任意', '家', '公司'] as Action['context'][]).map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field-row action-plan-fields">
              <div><label className="field">归属项目</label><select value={actionProjectId} onChange={(event) => setActionProjectId(event.target.value)}><option value="">不放入项目</option>{projects.filter((project) => project.id !== undefined && project.status !== 'archived').map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}</select></div>
              <div><label className="field">截止日</label><input type="date" value={actionDueDay} onChange={(event) => setActionDueDay(event.target.value)} /></div>
              <label className="action-today-toggle"><input type="checkbox" checked={actionToday} onChange={(event) => setActionToday(event.target.checked)} /> 加入今天队列</label>
            </div>
            <button className="btn btn-primary" onClick={add} disabled={!title.trim()}>
              加入行动池
            </button>
          </div>
        )}

        <div style={{ marginTop: 10 }}>
          {todoList.length === 0 && <div className="empty">行动池空空如也。</div>}
          {todoList.map((a) => (
            <div className={`action-row actions-queue-row${a.id === reco?.id ? ' recommended' : ''}`} data-action-id={a.id} key={a.id}>
              <div className="actions-queue-copy">
                <div className="actions-queue-tags">
                  {a.id === reco?.id && <span className="tag tag-blue">现在推荐</span>}
                  {!!plannedToday.get(a.id!) && <span className="tag">今日计划 {plannedToday.get(a.id!)} 分钟</span>}
                  {a.status === 'in_progress' && <span className="tag">进行中</span>}
                  {a.status === 'blocked' && <span className="tag">阻塞</span>}
                </div>
                <span className="a-title">{a.title}</span>
                <span className="p-meta">
                  P{a.priority} · {a.minutes} 分钟 · 精力{a.energy} · {a.context}
                  {a.projectId != null && ` · ${projects.find(p => p.id === a.projectId)?.title ?? '项目'}`}
                </span>
                {!canStartAction({ ...a, status: a.status === 'in_progress' ? 'todo' : a.status }, state.actions, projects) && <span className="actions-queue-status">暂不可完成：请检查前置任务、阻塞状态或项目是否暂停。</span>}
              </div>
              <div className="actions-queue-controls">
              {a.projectId != null && <a className="btn btn-sm" href={`#project/${a.projectId}`}>打开计划</a>}
              <button className="btn btn-sm" disabled={!canStartAction({ ...a, status: a.status === 'in_progress' ? 'todo' : a.status }, state.actions, projects)} onClick={() => complete(a.id)}>
                完成
              </button>
              <button className="btn-danger-ghost btn btn-sm" onClick={() => remove(a.id)}>
                删除
              </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <details className="card actions-disclosure" onToggle={event => setShowTools(event.currentTarget.open)}>
        <summary>任务管理工具<span>编辑旧任务 · 全局日历</span></summary>
        {showTools && <div className="actions-disclosure-content">
          <p className="card-hint">仅在管理已有任务、子任务或跨项目截止日时展开；完整排程请进入项目。</p>
          <TaskTree />
      <section className="action-calendar">
        <div className="toolbar" style={{ marginBottom: 8 }}><div><div className="action-timer-kicker">内置日历</div><h3 className="card-title">未来 7 天</h3></div><span className="card-hint" style={{ margin: 0 }}>点击 ＋ 后二次确认，才会写入 Apple 日历。</span></div>
        <div className="action-calendar-grid">{Array.from({ length: 7 }, (_, index) => {
          const date = new Date(); date.setHours(0, 0, 0, 0); date.setDate(date.getDate() + index)
          const key = dayStr(date.getTime())
          const items = (state?.actions ?? []).filter(action => !['done', 'abandoned'].includes(action.status) && ((state?.planner.metas ?? []).some(m => m.actionId === action.id && m.task.slots.some(s => s.day === key)) || (action.dueAt && dayStr(action.dueAt) === key)))
          return <div className={`action-calendar-day${index === 0 ? ' today' : ''}`} key={key}><strong>{index === 0 ? '今天' : new Intl.DateTimeFormat('zh-CN', { weekday: 'short' }).format(date)}</strong><span>{date.getMonth() + 1}/{date.getDate()}</span>{items.length === 0 ? <small>—</small> : items.map((action) => <div className="calendar-action" key={action.id}><span>{action.title}</span><button type="button" title="添加到 Apple 日历" onClick={() => { if (action.id === undefined || !window.confirm(`要把「${action.title}」添加到 Apple 日历吗？系统会请求 macOS 日历权限。`)) return; setCalendarNotice(''); void fetch('/api/calendar/apple', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actionId: action.id }) }).then(async (response) => { if (!response.ok) throw new Error((await response.json().catch(() => ({})) as { error?: string }).error ?? `HTTP ${response.status}`); setCalendarNotice(`已请求写入 Apple 日历：${action.title}`) }).catch(onErr) }}>＋</button></div>)}</div>
        })}</div>
        {calendarNotice && <p role="status">{calendarNotice}</p>}
      </section>
        </div>}
      </details>

      <details className="card actions-disclosure">
        <summary>最近完成<span>{dones.length ? `最近 ${dones.length} 项` : '暂无记录'}</span></summary>
        <div className="actions-disclosure-content">
        {dones.length === 0 ? (
          <div className="empty">还没有完成记录。</div>
        ) : (
          dones.map((a) => (
            <div className="action-row done" key={a.id}>
              <span className="a-title">{a.title}</span>
              <span className="p-meta">{fmtTime(a.doneAt ?? a.createdAt)}</span>
            </div>
          ))
        )}
        </div>
      </details>
    </>
  )
}
