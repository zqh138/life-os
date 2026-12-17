import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { schedulePlan, extendStudyTasks, alignAiRecurrences, fillStudyEmptyDays, todayDay, addDays } from '../src/lib/project-plan.ts'

const task = (key, patch = {}) => ({ key, title: key, stage: '训练', minutes: 15, weight: 50, why: '支撑目标', steps: '练习并记录错题', criterion: '记录用时和正确率', dependencies: [], resources: [], status: 'todo', protected: false, source: 'ai', slots: [], ...patch })
const profile = { goal: '四级备考', baseline: '需要测评', startDay: '2026-10-06', deadline: '2026-12-12', globalMinutes: 90, projectMinutes: 60, weekdays: [0, 1, 2, 3, 4, 5, 6] }

test('AI周重复落在不可投入日时对齐工作日，并展开每次；手工规则不被悄悄移动', () => {
  const p = {...profile, weekdays:[1,2,3,4,5]}
  const weekly = task('weekly', {title:'每周复盘', timing:{startDay:'2026-10-10',endDay:p.deadline,everyDays:7}})
  const aligned = alignAiRecurrences(p, [weekly])
  assert.equal(aligned.tasks[0].timing.startDay, '2026-10-12')
  assert.match(aligned.notices.join(''), /2026-10-10.*2026-10-12/)
  const result = schedulePlan(p, aligned.tasks)
  assert.deepEqual(result.conflicts, [])
  assert.equal(result.tasks.length, 9)
  assert.ok(result.tasks.every(t => t.slots[0].day === t.series.day))
  assert.deepEqual(alignAiRecurrences(p,[{...weekly,source:'manual'}]).tasks[0], {...weekly,source:'manual'})
  assert.deepEqual(alignAiRecurrences(p,[{...weekly,protected:true}]).tasks[0], {...weekly,protected:true})
})

test('补空白只补可投入日，保留已有周复盘和考前安排；每个日期能查到真实任务', () => {
  const p = {...profile, startDay:todayDay(), deadline:addDays(todayDay(),28), weekdays:[1,2,3,4,5],projectMinutes:90}
  const originals = schedulePlan(p,[task('vocab',{title:'每天背单词'}), task('listen',{title:'听力训练'}), task('weekly',{title:'每周复盘',timing:{startDay:p.startDay,endDay:p.deadline,everyDays:1},minutes:10})]).tasks
  const withoutDaily = originals.filter(t => !t.series || t.series.day >= addDays(p.deadline,-4))
  const filled = schedulePlan(p,fillStudyEmptyDays(p,withoutDaily))
  assert.deepEqual(filled.conflicts,[])
  for(let day=p.startDay;day<=p.deadline;day=addDays(day,1)) {
    if(p.weekdays.includes(new Date(day+'T00:00:00Z').getUTCDay())) assert.ok(filled.tasks.some(t=>t.slots.some(s=>s.day===day)), `漏排${day}`)
  }
  for(const old of withoutDaily) assert.ok(filled.tasks.some(t=>t.key===old.key && t.minutes===old.minutes))
  assert.equal(fillStudyEmptyDays(p,filled.tasks).length,filled.tasks.length)
})

test('重复训练不是一次性任务：每天展开，考前模考不挤到十月', () => {
  const result = schedulePlan(profile, [task('daily', { timing: { startDay: profile.startDay, endDay: profile.deadline, everyDays: 1 } }), task('mock', { timing: { startDay: '2026-12-05', endDay: '2026-12-12' } })])
  assert.deepEqual(result.conflicts, [])
  assert.equal(result.tasks.filter(t => t.series?.key === 'daily').length, 68)
  assert.equal(result.tasks.find(t => t.series?.day === '2026-12-12').slots[0].day, '2026-12-12')
  assert.ok(result.tasks.find(t => t.key === 'mock').slots[0].day >= '2026-12-05')
})

test('工作日、间隔复习、重复依赖和日期窗口不足都真实检查', () => {
  const p = { ...profile, startDay: '2026-10-05', deadline: '2026-10-12', weekdays: [1, 2, 3, 4, 5], projectMinutes: 40 }
  const result = schedulePlan(p, [task('train', { timing: { startDay: p.startDay, endDay: p.deadline, everyDays: 1 } }), task('review', { minutes: 10, dependencies: ['train'], timing: { startDay: p.startDay, endDay: p.deadline, offsetDays: [1, 3, 7] } })])
  assert.deepEqual(result.conflicts, [])
  assert.equal(result.tasks.filter(t => t.series?.key === 'train').length, 6)
  const review = result.tasks.find(t => t.series?.key === 'review' && t.series.day === '2026-10-12')
  assert.equal(review.dependencies[0], 'train_20261012')
  assert.equal(review.slots[0].startMinute, 15)
  assert.match(schedulePlan(p, [task('full', { minutes: 90, timing: { startDay: p.startDay, endDay: p.startDay } })]).conflicts.join(''), /日期窗口/)
  assert.throws(() => schedulePlan(p, [task('bad', { timing: { startDay: p.startDay, endDay: p.deadline, everyDays: 0 } })]), /重复间隔/)
})

test('备考补齐复用原任务、覆盖到目标日，第二次不重复堆积；普通项目不凭空填日历', () => {
  const p = { ...profile, startDay: todayDay(), deadline: addDays(todayDay(), 35) }
  const originals = schedulePlan(p, [task('vocab', { title: '每天背单词' }), task('listen', { title: '听力训练' }), task('mock', { title: '模拟练习', minutes: 60 })]).tasks
  const result = schedulePlan(p, extendStudyTasks(p, originals))
  assert.deepEqual(result.conflicts, [])
  assert.ok(result.tasks.some(t => t.series?.day === p.deadline))
  assert.ok(result.tasks.find(t => t.key === 'study_final').slots.every(s => s.day >= addDays(p.deadline, -7)))
  assert.equal(result.tasks.filter(t => t.key === 'study_final').length, 1)
  const segmented = schedulePlan({ ...p, projectMinutes: 30 }, extendStudyTasks({ ...p, projectMinutes: 30 }, [task('big', { title: '听力整套训练', minutes: 40 })]))
  assert.ok(segmented.tasks.find(t => t.series?.key === 'study_big').criterion.includes('不代表整套任务完成'))
  const again = schedulePlan(p, extendStudyTasks(p, result.tasks))
  assert.deepEqual(again.conflicts, [])
  assert.equal(again.tasks.length, result.tasks.length)
  assert.throws(() => extendStudyTasks(p, [task('work')]), /没有识别/)
  const weekend = { ...p, weekdays: [0, 6] }
  assert.doesNotThrow(() => schedulePlan(weekend, extendStudyTasks(weekend, [task('v', { title: '背诵词汇' })])))
})

test('旧草稿同步：无关项目不拦截，本项目进度变化可恢复并保留未保存输入', { timeout: 15000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'life-os-continuity-'))
  process.env.LIFE_OS_DB_PATH = join(dir, 'test.db')
  const dbm = await import('../server/db.ts'), planner = await import('../server/plans.ts')
  t.after(() => { dbm.db.close(); rmSync(dir, { recursive: true, force: true }) })
  const id = dbm.insertProject({ title: '四级', objective: '持续练习', dueAt: null })
  const aid = dbm.insertAction({ title: '已有词汇训练', minutes: 15, priority: 2, energy: '中', context: '任意', projectId: id })
  const p = { ...profile, startDay: todayDay(), deadline: addDays(todayDay(), 20) }
  const draft = planner.manualDraft(id, p)
  const local = [...draft.tasks, task('local', { steps: '尚未保存的手工步骤' })]
  dbm.insertProject({ title: '完全无关项目', objective: '无关', dueAt: null })
  assert.doesNotThrow(() => planner.previewPlan(id, p, local, draft.fingerprint, false))
  dbm.completeAction(aid)
  assert.throws(() => planner.previewPlan(id, p, local, draft.fingerprint, false), /来源已变化/)
  const before = JSON.stringify({ actions: dbm.allActions(), drafts: planner.plannerState().drafts })
  const synced = await planner.planOperation('sync', { projectId: id, profile: p, tasks: local, draftToken: draft.token })
  assert.equal(synced.tasks.find(x => x.existingId === aid).status, 'done')
  assert.equal(synced.tasks.find(x => x.key === 'local').steps, '尚未保存的手工步骤')
  assert.equal(JSON.stringify({ actions: dbm.allActions(), drafts: planner.plannerState().drafts }), before)
  assert.doesNotThrow(() => planner.previewPlan(id, p, synced.tasks, synced.fingerprint, false))
  // 历史草稿没有sourceTasks，也能安全同步；冲突本地版本仍可找回。
  const raw = planner.plannerState().drafts[0]
  delete raw.sourceTasks; raw.fingerprint = 'legacy'
  dbm.db.prepare('UPDATE project_plan_drafts SET payload=? WHERE project_id=?').run(JSON.stringify(raw), id)
  const changed = local.map(x => x.existingId === aid ? { ...x, steps: '本地希望增加的新步骤' } : x)
  const legacy = await planner.planOperation('sync', { projectId: id, profile: p, tasks: changed, draftToken: raw.token })
  assert.equal(legacy.tasks.find(x => x.existingId === aid).status, 'done')
  assert.ok(legacy.recoveredEdits.some(r => r.content.includes('本地希望增加的新步骤')))
  const newest = planner.manualDraft(id, p)
  await assert.rejects(() => planner.planOperation('sync', { projectId: id, profile: p, tasks: changed, draftToken: raw.token }), /不会覆盖新草稿/)
  assert.equal(planner.plannerState().drafts[0].token, newest.token)
  // 每日展开后的行动仍共用SQLite；完成一天不把整个系列标为完成。
  const recurring = planner.previewPlan(id, p, [...newest.tasks, task('daily', { timing: { startDay: p.startDay, endDay: p.deadline, everyDays: 1 } })], newest.fingerprint)
  planner.activatePlan(id, recurring.token, true)
  const daily = dbm.allActions().filter(x => x.projectId === id && x.title.startsWith('daily'))
  assert.equal(daily.length, 21)
  planner.recordPlanResult(daily[0].id, 15, '今日练习完成', true)
  assert.equal(dbm.allActions().find(x => x.id === daily[1].id).status, 'todo')
  const future = planner.manualDraft(id, p)
  assert.ok(future.tasks.find(x => x.existingId === daily[0].id).protected)
  const extension = await planner.planOperation('extend', { projectId: id, profile: p, tasks: [...future.tasks, task('listen', { title: '听力训练' })], draftToken: future.token })
  assert.equal(extension.tasks.filter(x => x.existingId !== undefined).length, future.tasks.length)
  const adopted = planner.previewPlan(id, p, extension.tasks, extension.fingerprint)
  planner.activatePlan(id, adopted.token, true)
  const rule = planner.plannerState().metas.find(m => m.task.source === 'rule' && m.task.status === 'todo' && !m.task.dependencies.length)
  assert.equal(rule.task.protected, false)
  planner.recordPlanResult(rule.actionId, rule.task.minutes, '一次训练完成', true)
  const laterProfile = { ...p, deadline: addDays(p.deadline, 7) }
  const later = planner.manualDraft(id, laterProfile)
  const extended = await planner.planOperation('extend', { projectId: id, profile: laterProfile, tasks: later.tasks, draftToken: later.token })
  assert.ok(extended.tasks.some(t => t.series?.day === laterProfile.deadline))
  assert.equal(extended.tasks.find(t => t.existingId === rule.actionId).status, 'done')
  assert.equal(new Set(extended.tasks.map(t => t.key)).size, extended.tasks.length)
  // AI参谋读取的待办快照也不能抢跑未来排程，不仅前端标签过滤。
  const futureId = dbm.insertAction({title:'仅在未来执行的唯一训练', minutes:15, priority:5, energy:'中', context:'任意', projectId:id})
  const futureTask = task('future', {title:'仅在未来执行的唯一训练', slots:[{day:addDays(todayDay(),7),startMinute:0,minutes:15}]})
  dbm.db.prepare('INSERT INTO action_plan_meta(action_id,payload) VALUES(?,?)').run(futureId, JSON.stringify({actionId:futureId,projectId:id,task:futureTask}))
  let sent = ''
  const mock = createServer(async (req,res) => {
    let body = ''; for await (const chunk of req) body += chunk
    sent = JSON.parse(body).messages.at(-1).content
    res.writeHead(200, {'Content-Type':'application/json'})
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({title:'核对今日错题',why:'依据今日练习',minutes:15,energy:'中',existingActionId:null,projectId:id})}}]}))
  })
  await new Promise(resolve => mock.listen(0,'127.0.0.1',resolve))
  t.after(() => new Promise(resolve => mock.close(resolve)))
  const {whatNow} = await import('../server/whatNow.ts')
  await whatNow({ai:{baseURL:`http://127.0.0.1:${mock.address().port}/v1`,apiKey:'mock-only',model:'mock'},mode:'db',minutes:30,energy:'中'})
  assert.doesNotMatch(sent, /仅在未来执行的唯一训练/)
  assert.match(sent, /行动池待办/)
})
