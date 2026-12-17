/** 项目计划的可序列化数据与确定性排程；不依赖浏览器或数据库。 */
export interface PlanProfile {
  goal: string
  baseline: string
  startDay: string
  deadline: string
  globalMinutes: number
  projectMinutes: number
  weekdays: number[]
  decisionId?: number
}
export interface PlanResource {
  title: string
  url: string
  status: 'unverified' | 'reachable' | 'unavailable'
  access: string
  checkedAt?: number
}
export interface PlanSlot { day: string; minutes: number; startMinute: number }
export interface PlanTiming { startDay: string; endDay: string; everyDays?: number; offsetDays?: number[] }
export interface PlanTask {
  key: string
  existingId?: number
  title: string
  stage: string
  minutes: number
  weight: number
  why: string
  steps: string
  criterion: string
  dependencies: string[]
  resources: PlanResource[]
  status: string
  protected: boolean
  source: 'ai' | 'manual' | 'existing' | 'rule'
  slots: PlanSlot[]
  timing?: PlanTiming
  series?: { key: string; title: string; day: string }
}
export interface PlanDraft {
  token: string
  projectId: number
  fingerprint: string
  profile: PlanProfile
  tasks: PlanTask[]
  conflicts: string[]
  warnings: string[]
  changes: string[]
  createdAt: number
  sourceTasks?: PlanTask[]
  recoveredEdits?: { title: string; content: string }[]
}
export interface PlanMeta {
  actionId: number
  projectId: number
  task: PlanTask
  baseline: string
  feedback?: { minutes: number; result: string; accuracy?: number; createdAt: number; sessions?: { day: string; minutes: number; result: string; accuracy?: number; createdAt: number }[] }
}
export interface PlannerState {
  globalMinutes: number
  plans: { projectId: number; profile: PlanProfile; revision: number; updatedAt: number }[]
  metas: PlanMeta[]
  drafts: PlanDraft[]
  history: { projectId: number; revision: number; createdAt: number; changes: string[]; recoveredEdits?: PlanDraft['recoveredEdits'] }[]
}
export const emptyPlanner: PlannerState = { globalMinutes: 60, plans: [], metas: [], drafts: [], history: [] }
export function todayDay(now = Date.now()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}
export function validDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}
export function addDays(day: string, count: number): string {
  return new Date(Date.parse(day + 'T00:00:00Z') + count * 86400000).toISOString().slice(0, 10)
}
export function weekDays(day: string): string[] {
  const weekday = new Date(day + 'T00:00:00Z').getUTCDay()
  const monday = addDays(day, -(weekday + 6) % 7)
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}
export function dayEnd(day: string): number { return Date.parse(day + 'T23:59:59+08:00') }
export function validateProfile(p: PlanProfile): void {
  if (!p || typeof p.goal !== 'string' || !p.goal.trim() || p.goal.length > 3000 || typeof p.baseline !== 'string' || !p.baseline.trim() || p.baseline.length > 6000) throw new Error('请填写目标和当前基础（不了解基础也请明确写出）')
  if (!validDay(p.startDay) || !validDay(p.deadline) || p.deadline < p.startDay || (Date.parse(p.deadline) - Date.parse(p.startDay)) / 86400000 > 365) throw new Error('请选择有效的起止日期，计划跨度不超过一年')
  if (![p.globalMinutes, p.projectMinutes].every(n => Number.isInteger(n) && n >= 5 && n <= 720) || p.projectMinutes > p.globalMinutes) throw new Error('每日预算应为5–720分钟，项目预算不能超过全局预算')
  if (!Array.isArray(p.weekdays) || !p.weekdays.length || p.weekdays.some(n => !Number.isInteger(n) || n < 0 || n > 6)) throw new Error('至少选择一个可学习/工作的星期')
  if (p.decisionId !== undefined && (!Number.isInteger(p.decisionId) || p.decisionId < 1)) throw new Error('决策编号无效')
}
export function safeResourceUrl(raw: string): string {
  const url = new URL(raw)
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hostname === 'localhost' || url.hostname.endsWith('.local') || !url.hostname.includes('.')) throw new Error('资源需要不带凭据的公共 HTTPS 网址')
  return url.href
}
export function validateTasks(tasks: PlanTask[]): void {
  if (!Array.isArray(tasks) || !tasks.length || tasks.length > 2000) throw new Error('计划需要1–2000项任务（含每日重复任务）')
  const keys = new Set<string>()
  for (const t of tasks) {
    if (!t || typeof t.key !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(t.key) || keys.has(t.key)) throw new Error('任务标识重复或无效')
    keys.add(t.key)
    if (typeof t.title !== 'string' || !t.title.trim() || t.title.length > 300 || !Number.isInteger(t.minutes) || t.minutes < 1 || t.minutes > 10080 || !Number.isInteger(t.weight) || t.weight < 1 || t.weight > 100) throw new Error('请检查任务名称、时长（1–10080分钟）和权重（1–100）')
    for (const field of ['stage', 'why', 'steps', 'criterion'] as const) if (typeof t[field] !== 'string' || t[field].length > 6000) throw new Error('任务说明无效或过长')
    if (!t.stage.trim() || !t.steps.trim() || !t.criterion.trim() || !t.why.trim()) throw new Error('每个任务需要阶段、具体步骤、完成标准和权重理由')
    if (!Array.isArray(t.dependencies) || t.dependencies.length > 200 || !Array.isArray(t.resources) || t.resources.length > 5) throw new Error('依赖或资源格式无效')
    if (t.timing) {
      const s = t.timing
      if (!validDay(s.startDay) || !validDay(s.endDay) || s.endDay < s.startDay || Date.parse(s.endDay) - Date.parse(s.startDay) > 365 * 86400000) throw new Error('任务日期窗口无效或超过一年')
      if (s.everyDays !== undefined && (!Number.isInteger(s.everyDays) || s.everyDays < 1 || s.everyDays > 365 || t.existingId !== undefined)) throw new Error('重复间隔应为1–365天；已有任务请新增重复练习，不改写原编号')
      if (s.offsetDays !== undefined && (!Array.isArray(s.offsetDays) || !s.offsetDays.length || s.offsetDays.length > 30 || s.offsetDays.some(n => !Number.isInteger(n) || n < 0 || n > 365) || s.everyDays !== undefined || t.existingId !== undefined)) throw new Error('间隔复习需要1–30个有效间隔，不能和重复间隔同时使用')
    }
    for (const r of t.resources) { if (!r || typeof r.title !== 'string' || r.title.length > 300) throw new Error('资源标题无效'); safeResourceUrl(r.url) }
  }
  for (const t of tasks) if (t.dependencies.some(k => !keys.has(k) || k === t.key) || new Set(t.dependencies).size !== t.dependencies.length) throw new Error('前置任务不存在、重复或指向自己')
  const visiting = new Set<string>(), visited = new Set<string>()
  const visit = (key: string) => {
    if (visiting.has(key)) throw new Error('任务依赖形成循环，请修改前置任务')
    if (visited.has(key)) return
    visiting.add(key)
    for (const dep of tasks.find(t => t.key === key)!.dependencies) visit(dep)
    visiting.delete(key); visited.add(key)
  }
  tasks.forEach(t => visit(t.key))
}
/** 只纠正AI新规则的周末锚点；保护/手工规则不改，所有对齐必须在建议中明示。 */
export function alignAiRecurrences(profile: PlanProfile, input: PlanTask[]): {tasks: PlanTask[]; notices: string[]} {
  validateProfile(profile); validateTasks(input)
  const notices: string[] = []
  const tasks = input.map(t => {
    if (t.source !== 'ai' || t.existingId !== undefined || t.protected || t.series) return t
    let timing = t.timing
    if (!timing && /^(每天|每日|每周)/.test(t.title)) {
      timing = {startDay:profile.startDay,endDay:profile.deadline,everyDays:t.title.startsWith('每周') ? 7 : 1}
      notices.push(`「${t.title}」已按名称中的频率展开到具体日期，不再只排一次`)
    }
    if (!timing) return t
    if (timing.everyDays && timing.everyDays % 7 === 0 && !profile.weekdays.includes(new Date(timing.startDay + 'T00:00:00Z').getUTCDay())) {
      let day = timing.startDay > profile.startDay ? timing.startDay : profile.startDay
      while (day <= timing.endDay && day <= profile.deadline && !profile.weekdays.includes(new Date(day + 'T00:00:00Z').getUTCDay())) day = addDays(day,1)
      if (day > timing.endDay || day > profile.deadline) throw new Error(`「${t.title}」的日期窗口内没有可投入日；请延长窗口或选择该星期，不会擅自改变工作日`)
      notices.push(`「${t.title}」的重复开始日从${timing.startDay}对齐到可投入日${day}，保留每${timing.everyDays}天一次；请在时间表核对`)
      timing = {...timing,startDay:day}
    }
    return {...t,timing}
  })
  return {tasks,notices}
}

/** 规则展开成独立任务，每一天有自己的完成状态；不创建第二套执行记录。 */
export function expandPlanTasks(profile: PlanProfile, input: PlanTask[]): PlanTask[] {
  validateTasks(input)
  const groups = new Map<string, PlanTask[]>()
  for (const t of input) {
    const rule = t.timing
    if (!rule || (rule.everyDays === undefined && rule.offsetDays === undefined)) { groups.set(t.key, [structuredClone(t)]); continue }
    const instances: PlanTask[] = []
    for (let day = rule.startDay, offset = 0; day <= rule.endDay; day = addDays(day, 1), offset++) {
      if (day < profile.startDay || day > profile.deadline || !profile.weekdays.includes(new Date(day + 'T00:00:00Z').getUTCDay())) continue
      if (rule.offsetDays ? !rule.offsetDays.includes(offset) : offset % rule.everyDays! !== 0) continue
      instances.push({ ...structuredClone(t), key: `${t.key.slice(0, 60)}_${day.replaceAll('-', '')}`, title: `${t.title.slice(0, 270)} · ${day.slice(5)}`, timing: { startDay: day, endDay: day }, series: { key: t.key, title: t.title, day }, slots: [] })
    }
    if (!instances.length) throw new Error(`「${t.title}」的重复规则没有可投入日期，请检查开始日、间隔和工作日`)
    groups.set(t.key, instances)
  }
  const expanded = [...groups.values()].flat()
  for (const t of expanded) t.dependencies = t.dependencies.map(key => {
    const dep = groups.get(key)!
    if (dep.length === 1 && dep[0].key === key) return key
    const limit = t.timing?.startDay ?? profile.deadline
    const latest = dep.filter(d => d.series!.day <= limit).at(-1)
    if (!latest) throw new Error(`「${t.title}」早于重复前置任务，请调整阶段日期`)
    return latest.key
  })
  validateTasks(expanded)
  return expanded
}

/** 明确的备考补齐入口：复用用户当前材料；预算不足报冲突，不虚构课程或完成记录。 */
export function extendStudyTasks(profile: PlanProfile, input: PlanTask[]): PlanTask[] {
  const active = input.filter(t => !['done', 'abandoned'].includes(t.status) && !t.series)
  const candidates = active.filter(t => /词汇|背诵|单词|听力|精听|阅读/.test(t.title) && !/考前|模考|模拟|测评|框架|建立|制定|收集|搜集/.test(t.title)).sort((a, b) => Number(/每天|每日/.test(b.title)) - Number(/每天|每日/.test(a.title)) || Number(b.existingId !== undefined) - Number(a.existingId !== undefined))
  // 每个基本题型只沿用一份练习，不把不同阶段的同类任务/考前复习都复制成每日训练。
  const routines: PlanTask[] = []
  for (const domain of [/词汇|背诵|单词/, /听力|精听/, /阅读/]) {
    const match = candidates.find(t => domain.test(t.title) && !routines.some(r => r.key === t.key))
    if (match) routines.push(match)
  }
  const savedSeries = [...new Set(input.filter(t => t.existingId !== undefined && t.series?.key.startsWith('study_')).map(t => t.series!.key))]
  if (!routines.length && !savedSeries.length) throw new Error('没有识别到可延展的训练任务。请先加入具体练习，或让AI按目标补充；不会凭空填满日历')
  const start = profile.startDay < todayDay() ? todayDay() : profile.startDay
  let firstWorkDay = start
  while (firstWorkDay <= profile.deadline && !profile.weekdays.includes(new Date(firstWorkDay + 'T00:00:00Z').getUTCDay())) firstWorkDay = addDays(firstWorkDay, 1)
  if (firstWorkDay > profile.deadline) throw new Error('目标日前没有可投入日，请调整日期或工作日')
  const budget = Math.max(1, Math.floor(profile.projectMinutes * 0.6 / Math.max(1, routines.length)))
  const next = input.filter(t => !(t.existingId === undefined && (t.series?.key.startsWith('study_') || t.key.startsWith('study_'))))
  for (const t of routines) {
    const key = `study_${t.key.slice(0, 45)}`
    if (input.some(x => x.series?.key === key && x.existingId !== undefined)) continue
    // 原行动/手工编辑保留；训练从下一天接续，以明确前置联通。
    const afterOriginal = t.slots.at(-1)?.day ?? start
    const priorStart = input.filter(x => x.series?.key === key).map(x => x.series!.day).sort()[0]
    const firstDay = priorStart ?? addDays(afterOriginal > start ? afterOriginal : start, 1)
    if (firstDay > profile.deadline) continue
    next.push({ ...t, key, existingId: undefined, title: `持续练习：${t.title.slice(0, 220)}${t.minutes > budget ? "（分段）" : ""}`, minutes: Math.min(t.minutes, budget), criterion: t.minutes > budget ? `记录本次实际练习量、用时、正确率和未完成部分；分段记录不代表整套任务完成。原目标：${t.criterion.slice(0, 5800)}` : t.criterion, stage: '持续专项训练', dependencies: [t.key], protected: false, source: 'rule', slots: [], series: undefined, timing: { startDay: firstDay, endDay: profile.deadline, everyDays: 1 }, steps: `本次按${Math.min(t.minutes, budget)}分钟计时，练习后记录真实完成量；未做完的题留待下一次，不假装完成整套。\n${t.steps.slice(0, 5800)}` })
  }
  for (const key of savedSeries) {
    const last = input.filter(t => t.existingId !== undefined && t.series?.key === key).sort((a, b) => a.series!.day.localeCompare(b.series!.day)).at(-1)!
    const everyDays = key === 'study_review' ? 3 : key === 'study_assess' ? 7 : 1
    const firstDay = addDays(last.series!.day, everyDays)
    if (firstDay <= profile.deadline) next.push({ ...last, key, existingId: undefined, title: last.series!.title, status: 'todo', protected: false, source: 'rule', slots: [], series: undefined, timing: { startDay: firstDay, endDay: profile.deadline, everyDays } })
  }
  if (!input.some(t => t.series?.key === 'study_review' && t.existingId !== undefined)) next.push({ key: 'study_review', title: '间隔复习与错题回测', stage: '间隔巩固', minutes: Math.max(1, Math.floor(profile.projectMinutes * 0.15)), weight: 65, why: '从实际错题回测，检查是否真正掌握', steps: '查看本周记录的错题与薄弱点；遮住答案重做，优先复习1天、3天、7天前的内容；记录仍未掌握的题。', criterion: '记录重做正确率、仍未掌握的题和下次复习重点', dependencies: [], resources: [], status: 'todo', protected: false, source: 'rule', slots: [], timing: { startDay: firstWorkDay, endDay: profile.deadline, everyDays: 3 } })
  if (!input.some(t => t.series?.key === 'study_assess' && t.existingId !== undefined)) next.push({ key: 'study_assess', title: '阶段限时测评与计划复盘', stage: '阶段测评', minutes: Math.max(1, Math.floor(profile.projectMinutes * 0.2)), weight: 80, why: '根据每周结果决定下一阶段的训练重点', steps: '用已确认的练习材料做一组限时测评；对比上周正确率与用时；记录薄弱题型，并通过「让AI修改」调整后续任务。不是整套模考。', criterion: '记录正确率、用时和下一周两项调整', dependencies: [], resources: [], status: 'todo', protected: false, source: 'rule', slots: [], timing: { startDay: firstWorkDay, endDay: profile.deadline, everyDays: 7 } })
  if (!input.some(t => t.existingId !== undefined && t.title.startsWith('考前模拟与复盘'))) {
    const mock = active.find(t => /模考|模拟/.test(t.title))
    next.push({ ...(mock ?? routines[0]), key: 'study_final', existingId: undefined, title: '考前模拟与复盘', stage: '考前验收', minutes: mock?.minutes ?? profile.projectMinutes, protected: false, source: 'rule', slots: [], series: undefined, dependencies: [], timing: { startDay: addDays(profile.deadline, -7) < start ? start : addDays(profile.deadline, -7), endDay: profile.deadline }, why: '把模拟与复盘保留到目标日前一周，不提前挤到首轮训练', steps: mock?.steps ?? '使用已确认的模拟材料，按材料规定的时间作答并复盘；若完整模考超过每日预算，请先增加预算，不以缩短考试代替整套模考。', criterion: mock?.criterion ?? '记录真实用时、正确率、错题和考前复习重点' })
  }
  return next
}
/** 用户明确要求补空白时，复用现有练习，只填完全空白的可投入日，既有安排不挤走。 */
export function fillStudyEmptyDays(profile: PlanProfile, input: PlanTask[]): PlanTask[] {
  validateProfile(profile); validateTasks(input)
  const occupied = new Set(input.flatMap(t => t.slots.map(s => s.day)))
  const gaps = new Set<string>()
  for (let day = profile.startDay > todayDay() ? profile.startDay : todayDay(); day <= profile.deadline; day = addDays(day,1)) {
    if (profile.weekdays.includes(new Date(day + 'T00:00:00Z').getUTCDay()) && !occupied.has(day)) gaps.add(day)
  }
  if (!gaps.size) return input
  const keys = new Set(input.map(t => t.key))
  const supplements = expandPlanTasks(profile, extendStudyTasks(profile,input)).filter(t => !keys.has(t.key) && t.source === 'rule' && t.series && gaps.has(t.series.day))
  const availableKeys = new Set([...keys, ...supplements.map(t => t.key)])
  return [...input, ...supplements.filter(t => t.dependencies.every(k => availableKeys.has(k)))]
}
/** 同日依赖按分钟顺序排；长任务分日；其他项目已占时间先预留。超载不启用。 */
export function schedulePlan(profile: PlanProfile, input: PlanTask[], reservations: PlanSlot[] = [], projectReservations: PlanSlot[] = []): { tasks: PlanTask[]; conflicts: string[] } {
  validateProfile(profile); validateTasks(input)
  const tasks = expandPlanTasks(profile, input), conflicts: string[] = []
  const globalUsed = new Map<string, number>(), projectUsed = new Map<string, number>()
  const occupied = new Map<string, { start: number; end: number }[]>()
  const reserve = (s: PlanSlot) => occupied.set(s.day, [...(occupied.get(s.day) ?? []), { start: s.startMinute, end: s.startMinute + s.minutes }].sort((a, b) => a.start - b.start))
  const end = new Map<string, { day: string; minute: number }>()
  const bump = (map: Map<string, number>, day: string, minutes: number) => map.set(day, (map.get(day) ?? 0) + minutes)
  reservations.forEach(s => { bump(globalUsed, s.day, s.minutes); reserve(s) })
  // 同项目已完成的实际投入同时占本项目额度；其区间已在全局预留中，不重复占位。
  projectReservations.forEach(s => bump(projectUsed, s.day, s.minutes))
  for (const t of tasks) {
    if (['done', 'abandoned'].includes(t.status)) { end.set(t.key, { day: profile.startDay, minute: 0 }); continue }
    if (t.protected && t.slots.length) {
      for (const s of t.slots) {
        if (!validDay(s.day) || !Number.isInteger(s.minutes) || s.minutes < 1 || !Number.isInteger(s.startMinute) || s.startMinute < 0) throw new Error('受保护任务的排程损坏')
        bump(globalUsed, s.day, s.minutes); bump(projectUsed, s.day, s.minutes)
        if ((occupied.get(s.day) ?? []).some(v => s.startMinute < v.end && s.startMinute + s.minutes > v.start)) conflicts.push(`${s.day} 受保护任务「${t.title}」与已有排程重叠；请先调整原计划`)
        reserve(s)
        if (s.day > profile.deadline) conflicts.push(`受保护任务「${t.title}」超过目标日；请保留原目标日或单独调整该任务`)
      }
      const last = t.slots.at(-1)!
      end.set(t.key, { day: last.day, minute: last.startMinute + last.minutes })
    } else t.slots = []
  }
  for (const [day, minutes] of globalUsed) if (day >= profile.startDay && minutes > profile.globalMinutes) conflicts.push(`${day} 全局已排${minutes}分钟，超过${profile.globalMinutes}分钟预算`)
  for (const [day, minutes] of projectUsed) if (day >= profile.startDay && minutes > profile.projectMinutes) conflicts.push(`${day} 本项目受保护任务超过项目预算`)
  // 狭窄窗口的前置也必须优先，否则晚期大任务会先占满本应留给每日练习的容量。
  const needed = new Map<string, string>(), children = new Map<string, PlanTask[]>()
  for (const t of tasks) for (const key of t.dependencies) children.set(key, [...(children.get(key) ?? []), t])
  const neededBy = (t: PlanTask): string => {
    if (needed.has(t.key)) return needed.get(t.key)!
    const day = [t.timing?.endDay ?? profile.deadline, ...(children.get(t.key) ?? []).map(neededBy)].sort()[0]
    needed.set(t.key, day); return day
  }
  const pending = tasks.filter(t => !end.has(t.key))
  while (pending.length) {
    const windowSize = (t: PlanTask) => t.timing ? Date.parse(t.timing.endDay) - Date.parse(t.timing.startDay) : Infinity
    const ready = pending.filter(t => t.dependencies.every(d => end.has(d))).sort((a, b) => neededBy(a).localeCompare(neededBy(b)) || windowSize(a) - windowSize(b) || b.weight - a.weight || a.key.localeCompare(b.key))
    if (!ready.length) { conflicts.push('前置任务无法完成，后续任务不能排程'); break }
    const task = ready[0]; pending.splice(pending.indexOf(task), 1)
    let remaining = task.minutes
    const latest = task.dependencies.map(k => end.get(k)!).sort((a, b) => b.day.localeCompare(a.day) || b.minute - a.minute)[0]
    if (task.dependencies.some(k => tasks.find(t => t.key === k)?.status === 'abandoned')) { conflicts.push(`「${task.title}」依赖已放弃的任务`); end.set(task.key, { day: addDays(profile.deadline, 1), minute: 0 }); continue }
    const startDay = task.timing?.startDay && task.timing.startDay > profile.startDay ? task.timing.startDay : profile.startDay
    const endDay = task.timing?.endDay && task.timing.endDay < profile.deadline ? task.timing.endDay : profile.deadline
    for (let day = startDay; day <= endDay && remaining > 0; day = addDays(day, 1)) {
      if (!profile.weekdays.includes(new Date(day + 'T00:00:00Z').getUTCDay()) || (latest && day < latest.day)) continue
      let start = latest?.day === day ? latest.minute : 0
      while (remaining > 0 && start < profile.globalMinutes) {
        const intervals = occupied.get(day) ?? []
        const blocking = intervals.find(v => start >= v.start && start < v.end)
        if (blocking) { start = blocking.end; continue }
        const next = intervals.find(v => v.start > start)
        const capacity = Math.min((next?.start ?? profile.globalMinutes) - start, profile.globalMinutes - (globalUsed.get(day) ?? 0), profile.projectMinutes - (projectUsed.get(day) ?? 0))
        if (capacity <= 0) break
        const minutes = Math.min(capacity, remaining), slot = { day, minutes, startMinute: start }
        task.slots.push(slot); reserve(slot); bump(globalUsed, day, minutes); bump(projectUsed, day, minutes); remaining -= minutes; start += minutes
      }
    }
    if (remaining > 0) conflicts.push(`「${task.title}」还有${remaining}分钟排不进${task.timing ? '日期窗口' : '目标日'}；增加时间、减少范围或调整日期`)
    const last = task.slots.at(-1)
    end.set(task.key, remaining ? { day: addDays(profile.deadline, 1), minute: 0 } : { day: last!.day, minute: last!.startMinute + last!.minutes })
  }
  for (const t of tasks.filter(t => t.protected && t.slots.length && !['done', 'abandoned'].includes(t.status))) {
    const first = t.slots[0]
    for (const key of t.dependencies) {
      const dep = end.get(key)
      if (dep && (dep.day > first.day || (dep.day === first.day && dep.minute > first.startMinute))) conflicts.push(`「${t.title}」的受保护日期早于前置任务；需先手动解决再启用`)
    }
  }
  return { tasks, conflicts: [...new Set(conflicts)] }
}
