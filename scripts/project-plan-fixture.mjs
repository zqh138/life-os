// 隔离 UI 验收：无用户密钥/数据，最长15分钟，退出必关闭自有进程。
import { mkdtempSync, openSync, writeFileSync, closeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
const dir = process.env.LIFE_OS_FIXTURE_DIR || mkdtempSync(join(tmpdir(), 'life-os-plan-ui-'))
process.env.LIFE_OS_DB_PATH = join(dir, 'fixture.db')
const dbm = await import('../server/db.ts')
const projectId = dbm.allProjects()[0]?.id ?? dbm.insertProject({ title: '四级备考 · 演示验收', objective: '隔离演示：从基线测评到专项练习和模拟复盘，不代表你的实际安排。', dueAt: null })
dbm.db.close()
const rawTasks = [
  ['baseline', '完成基线测评', '基线测评', 15, 90, [], '找出听力与阅读薄弱项', '完成一组小测；标出不会的题，按题型记录错误。', '记录各题型正确率及两个薄弱点'],
  ['listen', '听力精听与复述', '专项训练', 20, 80, ['baseline'], '根据测评补齐听力弱项', '听一段材料两遍；核对文本；不看文本复述主要信息。', '能复述主旨，整理3个听不出的表达'],
  ['read', '阅读定位练习', '专项训练', 25, 70, ['baseline'], '提高定位与核对证据的能力', '限时完成一段阅读，划出题干关键词与原文证据。', '每题有对应证据，记录正确率'],
  ['vocab', '错词整理与复习', '巩固提升', 40, 60, ['listen', 'read'], '复习来自真实错题的词汇', '整理错词含义与语境；遮住释义回忆；次日重测。', '两轮复习，记录遗忘词'],
  ['mock', '限时模拟与复盘', '模拟验收', 60, 85, ['vocab'], '验证练习能否迁移到限时任务', '按材料要求限时作答；核对答案，分类错误并制定下一轮练习。', '保存用时、正确率和下一轮两项调整'],
].map(([key, title, stage, minutes, weight, dependencies, why, steps, criterion]) => ({ key, title, stage, minutes, weight, dependencies, why, steps, criterion, resourceIds: [] }))
const mock = createServer(async (req, res) => {
  let body = ''; for await (const c of req) { body += c; if (body.length > 1e6) { res.writeHead(413).end(); return } }
  try {
    const input = JSON.parse(JSON.parse(body).messages.at(-1).content)
    if (input.instruction?.includes('模拟失败')) { res.writeHead(503).end(); return }
    const existing = input.existing ?? []
    const tasks = input.instruction ? (input.targetKey ? input.tasks.filter(t => t.key === input.targetKey) : input.tasks).map((t, i) => ({ ...t, resourceIds: [], ...(i === 0 ? { steps: '模拟修改：先做一组练习，再核对答案并记录薄弱点。', minutes: 15 } : {}) })) : existing.length ? existing.map(t => ({ ...t, resourceIds: [] })) : rawTasks
    if (input.instruction?.includes('验收重复任务')) tasks.push({ key:'weekly_browser',title:'每周复盘与下周计划',stage:'周复盘',minutes:15,weight:65,why:'依据真实错误调整重点',steps:'统计本周正确率并写下下周两项调整',criterion:'保留正确率和调整记录',dependencies:[],resourceIds:[],timing:{startDay:'2026-10-10',endDay:input.profile.deadline,everyDays:7} })
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ tasks }) } }] }))
  } catch { res.writeHead(400).end() }
})
await new Promise(r => mock.listen(19191, '127.0.0.1', r))
const fd = openSync(join(dir, 'services.log'), 'a')
const backend = spawn(process.execPath, ['--watch', '--experimental-strip-types', 'server/index.ts'], { cwd: resolve('.'), env: { ...process.env, PORT: '18787' }, stdio: ['ignore', fd, fd] })
const frontend = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '18773', '--strictPort'], { cwd: resolve('.'), env: { ...process.env, LIFE_OS_API_TARGET: 'http://127.0.0.1:18787' }, stdio: ['ignore', fd, fd] })
const metadata = { dir, projectId, backend: backend.pid, frontend: frontend.pid, url: `http://localhost:18773/#project/${projectId}`, mock: 'http://127.0.0.1:19191/v1' }
writeFileSync(join(dir, 'fixture.json'), JSON.stringify(metadata, null, 2)); console.log(JSON.stringify(metadata))
let closing = false
function stop() { if (closing) return; closing = true; backend.kill('SIGTERM'); frontend.kill('SIGTERM'); mock.close(); closeSync(fd); setTimeout(() => process.exit(0), 1000).unref() }
process.on('SIGINT', stop); process.on('SIGTERM', stop)
backend.on('exit', () => { if (!closing) stop() }); frontend.on('exit', () => { if (!closing) stop() })
setTimeout(stop, 15 * 60 * 1000)
