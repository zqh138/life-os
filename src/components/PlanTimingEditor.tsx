import type { PlanProfile, PlanTask, PlanTiming } from '../lib/project-plan'

export default function PlanTimingEditor({ task, profile, onChange }: { task: PlanTask; profile: PlanProfile; onChange: (timing: PlanTiming | undefined) => void }) {
  const timing = task.timing ?? { startDay: profile.startDay, endDay: profile.deadline }
  const mode = task.timing?.everyDays ? 'repeat' : task.timing?.offsetDays ? 'review' : task.timing ? 'window' : 'auto'
  return <fieldset className="pp-timing-editor"><legend>日期与重复安排</legend>
    {task.series && <p>这是一项独立的每日任务，完成只影响这一天：{task.series.day}。</p>}
    <label>安排方式<select value={mode} onChange={e => {
      const value = e.target.value
      onChange(value === 'auto' ? undefined : { startDay: timing.startDay, endDay: timing.endDay, ...(value === 'repeat' ? { everyDays: 1 } : value === 'review' ? { offsetDays: [1, 3, 7] } : {}) })
    }}><option value="auto">一次性 · 按预算排程</option><option value="window">一次性 · 指定日期窗口</option><option value="repeat" disabled={task.existingId !== undefined || !!task.series}>重复训练 · 每隔几天</option><option value="review" disabled={task.existingId !== undefined || !!task.series}>间隔复习 · 第1、3、7天</option></select></label>
    {mode !== 'auto' && <><div className="pp-form-grid"><label>最早开始<input type="date" value={timing.startDay} onChange={e => onChange({ ...timing, startDay: e.target.value })} /></label><label>最晚完成<input type="date" value={timing.endDay} onChange={e => onChange({ ...timing, endDay: e.target.value })} /></label></div>
      {mode === 'repeat' && <label>间隔（自然日）<input type="number" min="1" max="365" value={timing.everyDays ?? 1} onChange={e => onChange({ ...timing, everyDays: Number(e.target.value) })} /></label>}
      <p>只安排在你选择的可投入日。重复训练的时长是每次时长，检查后会展开为独立任务；不足的预算会明确报冲突。</p>
    </>}
  </fieldset>
}
