import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addDays, todayDay, weekDays, type PlanProfile, type PlanTask } from '../lib/project-plan'

const WEEK = ['周日','周一','周二','周三','周四','周五','周六']

/** 只读建议投影：采用前逐日核对，不能开始或完成尚未启用的任务。 */
export default function PlanSchedulePreview({tasks,profile}: {tasks: PlanTask[]; profile: PlanProfile}) {
  const [date,setDate] = useState(todayDay() < profile.startDay ? profile.startDay : todayDay() > profile.deadline ? profile.deadline : todayDay())
  const [selected,setSelected] = useState('')
  const dateInput = useRef<HTMLInputElement | null>(null)
  const days = weekDays(date)
  const covered = new Set(tasks.filter(t=>t.status !== 'abandoned').flatMap(t=>t.slots.map(s=>s.day)))
  const available: string[] = []
  for(let day=profile.startDay > todayDay() ? profile.startDay : todayDay();day<=profile.deadline;day=addDays(day,1)) {
    if(profile.weekdays.includes(new Date(day+'T00:00:00Z').getUTCDay())) available.push(day)
  }
  const gaps = available.filter(d=>!covered.has(d))
  const chosen = tasks.find(t=>t.key===selected)
  const pickDate = (value:string) => { if(value>=profile.startDay && value<=profile.deadline) {setDate(value);setSelected('')} }
  return <section className="pp-schedule-preview" aria-label="修改建议时间表">
    <div className="pp-section-head"><h3>建议时间表 · 尚未采用</h3><div className="pp-week-nav">
      <button type="button" aria-label="建议时间表上一周" disabled={days[0]<=profile.startDay} onClick={()=>pickDate(addDays(date,-7)<profile.startDay ? profile.startDay : addDays(date,-7))}><ChevronLeft size={17}/></button>
      <label>查看日期<input ref={dateInput} type="date" aria-label="建议时间表日期" value={date} min={profile.startDay} max={profile.deadline} onChange={e=>pickDate(e.target.value)}/></label>
      <button type="button" onClick={()=>pickDate(dateInput.current?.value ?? date)}>查看</button>
      <button type="button" aria-label="建议时间表下一周" disabled={days[6]>=profile.deadline} onClick={()=>pickDate(addDays(date,7)>profile.deadline ? profile.deadline : addDays(date,7))}><ChevronRight size={17}/></button>
    </div></div>
    <p>未来可投入日已安排 {available.length-gaps.length}/{available.length} 天，重复任务已展开为每次的具体日期。{gaps.length ? <button type="button" className="linklike" onClick={()=>pickDate(gaps[0])}>查看 {gaps.length} 个空缺日</button> : '没有空白可投入日。'}</p>
    <div className="pp-days full">{days.map(day=>{
      const outside = day<profile.startDay || day>profile.deadline
      const working = profile.weekdays.includes(new Date(day+'T00:00:00Z').getUTCDay())
      const list = tasks.filter(t=>t.status!=='abandoned' && t.slots.some(s=>s.day===day))
      const minutes = list.reduce((n,t)=>n+t.slots.filter(s=>s.day===day).reduce((v,s)=>v+s.minutes,0),0)
      return <div className={`pp-day${day===date ? ' selected' : ''}`} data-preview-day={day} key={day}>
        <button type="button" className="pp-day-heading" disabled={outside} onClick={()=>pickDate(day)}>{day.slice(5)} {WEEK[new Date(day+'T00:00:00Z').getUTCDay()]}</button>
        {list.map(t=><button type="button" className={`pp-day-task${selected===t.key ? ' selected' : ''}`} aria-pressed={selected===t.key} onClick={()=>{setDate(day);setSelected(t.key)}} key={t.key}><span>{t.title}</span><small>{t.slots.filter(s=>s.day===day).reduce((n,s)=>n+s.minutes,0)}分钟{t.series ? ' · 重复任务' : ''}{t.status==='done' ? ' · 已完成' : ''}</small></button>)}
        {!list.length && <small className="pp-day-empty">{outside ? '计划范围外' : !working ? '休息日 · 未选择投入' : '空缺 · 尚未排任务'}</small>}
        {!!list.length && <small className="pp-day-total">已排 {minutes} 分钟</small>}
      </div>
    })}</div>
    {chosen && <div className="pp-schedule-detail" aria-live="polite"><h4>{chosen.title}</h4><p className="pp-prewrap">{chosen.steps}</p><p>完成标准：{chosen.criterion}</p>{chosen.resources.map(r=><a key={r.url} href={r.url} target="_blank" rel="noopener noreferrer">{r.title}</a>)}</div>}
    <p className="pp-privacy">这是建议的日期预览，不是已启用计划。下方明确采用后，本页计划表与日历才会切换到这份草稿；仍需确认启用才能执行。</p>
  </section>
}
