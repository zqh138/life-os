import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { runAgent, type AgentEvent } from './agent.ts'
import {
  DB_PATH,
  db,
  allActions,
  allAttachments,
  allCheckIns,
  allDecisions,
  allMbtiSnapshots,
  allMbtiSelfReports,
  allPortraits,
  allPrincipleExceptions,
  allPrinciples,
  allProjects,
  applyWrite,
  counts,
  getLifeTreeDoc,
  migrate,
  type MigratePayload,
  type WriteOp,
} from './db.ts'
import type { LlmConfig } from './llm.ts'
import { chatOnce } from './llm.ts'
import { whatNow, type WhatNowBody } from './whatNow.ts'
import { BackupStore } from './backups.ts'
import { plannerState, planOperation, stewardPlanAdapter } from './plans.ts'
import { ExperienceApi } from './experiences.ts'
import { StewardService } from './steward.ts'

const PORT = Number(process.env.PORT ?? 8787)
const HOST = '127.0.0.1'
const execFileAsync = promisify(execFile)
const backups = new BackupStore(db, path.join(path.dirname(DB_PATH), 'backups'))
const experiences = new ExperienceApi(db, path.join(path.dirname(DB_PATH), 'experience-files'))
const steward = new StewardService(db, experiences.store, stewardPlanAdapter)
const activeWriters = new Set<ServerResponse>()
let restoring = false

async function handleBackup(req: IncomingMessage, res: ServerResponse, operation: string) {
  try {
    if (operation==='list') {
      sendJson(res,200,{items:backups.list(),directory:backups.directory,lastError:backups.lastError,busy:backups.busy})
    } else if (operation==='create') {
      sendJson(res,200,{item:await backups.create('manual')})
    } else if (operation==='preview') {
      const body = await readJson<{id?:string}>(req)
      sendJson(res,200,backups.preview(typeof body.id==='string' ? body.id : ''))
    } else {
      const body = await readJson<{token?:string;confirmed?:boolean}>(req)
      if (activeWriters.size || experiences.jobs.busy || steward.busy) throw new Error('仍有对话、经历分析或管家正在执行，请先停止后重试')
      if (restoring) throw new Error('恢复正在进行，请稍候')
      restoring=true
      steward.stopAll() // Restored grants cannot silently inherit old in-memory credentials.
      try {
        const result = await backups.restore(typeof body.token==='string' ? body.token : '',body.confirmed===true)
        sendJson(res,200,{ok:true,...result})
      } finally { restoring=false }
    }
  } catch (e) { sendJson(res,400,{error:e instanceof Error ? e.message : String(e)}) }
}

// 只允许本机页面访问：外部站点即使猜到端口，也读不到你的个人数据
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/

function applyCors(req: IncomingMessage, res: ServerResponse): boolean {
  const origin = req.headers.origin
  if (origin) {
    if (!LOCAL_ORIGIN.test(origin)) return false
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  return true
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(text)
}

function readBody(req: IncomingMessage, limitBytes = 4 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > limitBytes) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.once('aborted',()=>reject(new Error('请求已中断')))
    req.on('error', reject)
  })
}

async function readJson<T>(req: IncomingMessage): Promise<T> {
  const raw = await readBody(req)
  if (!raw.trim()) return {} as T
  return JSON.parse(raw) as T
}

/* ---------- 生肖闪卡静态托管 ----------
 * 卡页在 life-os 仓库外（用户素材库），每个生肖一个自包含的 web/ 目录，
 * 内部全部相对路径引用，因此整体挂到 /cards/NN/ 子路径下即可原样运行。
 * 根目录可用 LIFE_OS_CARD_ROOT 覆盖，方便素材库搬家。
 */
const CARD_ROOT = process.env.LIFE_OS_CARD_ROOT ?? '/Users/zqh/Documents/小项目/十二生肖RuiC闪卡'

const CARD_PROJECTS: Record<string, string> = {
  '01': '01-子鼠',
  '02': '02-丑牛',
  '03': '03-寅虎',
  '04': '04-卯兔',
  '05': '05-辰龙',
  '06': '06-巳蛇',
  '07': '07-午马',
  '08': '08-未羊',
  '09': '09-申猴',
  '10': '10-酉鸡',
  '11': '11-戌狗',
  '12': '12-亥猪',
}

const CARD_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
}

/** 限定在 base 目录内解析子路径，拒绝 .. 目录穿越 */
function insideDir(base: string, sub: string): string | null {
  const resolved = path.resolve(base, '.' + sub)
  return resolved === base || resolved.startsWith(base + path.sep) ? resolved : null
}

async function handleCards(res: ServerResponse, pathname: string): Promise<void> {
  const m = pathname.match(/^\/cards\/(\d{2})(\/.*)?$/)
  const project = m ? CARD_PROJECTS[m[1]] : undefined
  if (!project) {
    sendJson(res, 404, { error: '未知生肖编号' })
    return
  }
  const sub = !m![2] || m![2] === '/' ? '/index.html' : m![2]
  // /hero.png 是历史列表用的定妆照，在 web/ 之外的 renders/ 里，单独映射
  const base = path.join(CARD_ROOT, project, sub === '/hero.png' ? 'renders' : 'web')
  const file = insideDir(base, sub)
  if (!file) {
    sendJson(res, 404, { error: '路径越界' })
    return
  }
  try {
    const info = await stat(file)
    if (info.isDirectory()) throw new Error('dir')
    const data = await readFile(file)
    res.writeHead(200, {
      'Content-Type': CARD_MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'no-cache',
    })
    res.end(data)
  } catch {
    sendJson(res, 404, { error: '闪卡资源不存在' })
  }
}

/* ---------- 路由 ---------- */

function handleHealth(res: ServerResponse) {
  sendJson(res, 200, { ok: true, dbPath: DB_PATH, counts: counts() })
}

function handleState(res: ServerResponse) {
  sendJson(res, 200, {
    principles: allPrinciples(),
    decisions: allDecisions(),
    projects: allProjects(),
    actions: allActions(),
    principleExceptions: allPrincipleExceptions(),
    attachments: allAttachments(),
    checkins: allCheckIns(),
    portraits: allPortraits(),
    mbtiSnapshots: allMbtiSnapshots(),
    mbtiSelfReports: allMbtiSelfReports(),
    lifeTree: getLifeTreeDoc(),
    planner: plannerState(),
    counts: counts(),
  })
}

/** 用户在页面二次确认后才调用；JXA 走 macOS 原生日历授权，绝不自动建事件。 */
async function handleAppleCalendar(req: IncomingMessage, res: ServerResponse) {
  const body = await readJson<{ actionId?: number }>(req)
  const actionId = Number(body.actionId)
  if (!Number.isInteger(actionId) || actionId <= 0) {
    sendJson(res, 400, { error: '缺少有效的行动 id' })
    return
  }
  const action = allActions().find((item) => item.id === actionId)
  if (!action || !action.dueAt) {
    sendJson(res, 400, { error: '这条行动需要先设置截止日，才能加入日历' })
    return
  }
  const script = `function run(argv) {
    const Calendar = Application('Calendar');
    const calendars = Calendar.calendars();
    if (calendars.length === 0) throw new Error('没有可用的 Apple 日历');
    calendars[0].events.push(Calendar.Event({ summary: argv[0], startDate: new Date(argv[1]), endDate: new Date(argv[2]), description: argv[3] }));
    Calendar.save();
    return 'ok';
  }`
  try {
    const start = new Date(action.dueAt)
    const end = new Date(action.dueAt + Math.max(5, action.minutes) * 60_000)
    await execFileAsync('osascript', ['-l', 'JavaScript', '-e', script, action.title.slice(0, 200), start.toISOString(), end.toISOString(), `来自人生系统行动池${action.notes ? `：${action.notes.slice(0, 500)}` : ''}`], { timeout: 15_000, maxBuffer: 32 * 1024 })
    sendJson(res, 200, { ok: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    sendJson(res, 500, { error: `无法写入 Apple 日历：${message.slice(0, 300)}` })
  }
}

async function handleMigrate(req: IncomingMessage, res: ServerResponse) {
  const payload = await readJson<MigratePayload>(req)
  const result = migrate(payload)
  sendJson(res, 200, { ok: true, imported: result, counts: counts() })
}

/** 页面写操作统一入口：校验在 applyWrite 里集中做 */
async function handleWrite(req: IncomingMessage, res: ServerResponse) {
  const op = await readJson<WriteOp>(req)
  if (!op || typeof op.kind !== 'string') {
    sendJson(res, 400, { error: '缺少 kind 字段' })
    return
  }
  try {
    const result = applyWrite(op)
    sendJson(res, 200, { ok: true, ...(result ?? {}), counts: counts() })
  } catch (e) {
    sendJson(res, 400, { error: e instanceof Error ? e.message : String(e) })
  }
}

interface ChatBody {
  text?: string
  sessionId?: string
  ai?: Partial<LlmConfig>
  /** 是否允许本轮对话使用联网搜索工具 */
  search?: boolean
}

/** 浏览器侧 AI 功能的同源转发端点：非流式，返回 {content} */
async function handleLlm(req: IncomingMessage, res: ServerResponse) {
  const body = await readJson<{ system?: string; user?: string; ai?: Partial<LlmConfig> }>(req)
  const system = (body.system ?? '').trim()
  const user = (body.user ?? '').trim()
  const ai = body.ai
  if (!user) {
    sendJson(res, 400, { error: '缺少 user 字段' })
    return
  }
  if (!ai || !ai.apiKey || !ai.baseURL || !ai.model) {
    sendJson(res, 400, { error: '尚未配置 AI 接口，请先到「设置」填写 baseURL / API Key / 模型名' })
    return
  }
  const content = await chatOnce({ baseURL: ai.baseURL, apiKey: ai.apiKey, model: ai.model }, system, user)
  sendJson(res, 200, { content })
}

/** 「现在做什么」AI 推荐：db 只看本机数据，web 先联网搜索 */
async function handleWhatNow(req: IncomingMessage, res: ServerResponse) {
  const body = await readJson<WhatNowBody>(req)
  try {
    const result = await whatNow(body)
    sendJson(res, 200, result)
  } catch (e) {
    sendJson(res, 400, { error: e instanceof Error ? e.message : String(e) })
  }
}

/* ---------- 写操作审批闸门 ---------- */

interface PendingConfirm {
  resolve: (approved: boolean) => void
  timer: ReturnType<typeof setTimeout>
}

/** 等待用户审批的写操作，key 为 confirmId。服务重启即失效，属预期（一次性审批）。 */
const pendingConfirms = new Map<string, PendingConfirm>()

const CONFIRM_TIMEOUT_MS = 3 * 60 * 1000

function settleConfirm(id: string, approved: boolean): boolean {
  const p = pendingConfirms.get(id)
  if (!p) return false
  clearTimeout(p.timer)
  pendingConfirms.delete(id)
  p.resolve(approved)
  return true
}

async function handleConfirm(req: IncomingMessage, res: ServerResponse) {
  const body = await readJson<{ id?: string; approved?: boolean }>(req)
  if (!body.id || typeof body.approved !== 'boolean') {
    sendJson(res, 400, { error: '缺少 id 或 approved 字段' })
    return
  }
  if (!settleConfirm(body.id, body.approved)) {
    sendJson(res, 404, { error: '审批不存在或已处理' })
    return
  }
  sendJson(res, 200, { ok: true })
}

async function handleChat(req: IncomingMessage, res: ServerResponse) {
  const body = await readJson<ChatBody>(req)
  const text = (body.text ?? '').trim()
  if (!text) {
    sendJson(res, 400, { error: '缺少 text 字段' })
    return
  }

  const ai = body.ai
  const cfg: LlmConfig | null =
    ai && ai.apiKey && ai.baseURL && ai.model
      ? { baseURL: ai.baseURL, apiKey: ai.apiKey, model: ai.model }
      : null

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })

  let closed = false
  const myConfirms: string[] = []
  res.on('close', () => {
    closed = true
    // 客户端断开（停止/关页），挂起的审批一律按拒绝处理，避免 agent 干等
    for (const id of myConfirms) settleConfirm(id, false)
  })

  const emit = (e: AgentEvent) => {
    if (closed) return
    res.write(`data: ${JSON.stringify(e)}\n\n`)
  }

  // 心跳，避免长时间工具调用时连接被判定为空闲
  const heartbeat = setInterval(() => {
    if (!closed) res.write(': ping\n\n')
  }, 15000)

  try {
    await runAgent({
      sessionId: body.sessionId ?? 'default',
      text,
      cfg,
      search: body.search === true,
      emit,
      confirm: ({ name, summary, callId }) =>
        new Promise<boolean>((resolve) => {
          const id = randomUUID()
          const timer = setTimeout(() => {
            if (settleConfirm(id, false)) emit({ type: 'confirm-result', id, approved: false })
          }, CONFIRM_TIMEOUT_MS)
          pendingConfirms.set(id, {
            resolve: (approved) => {
              resolve(approved)
              emit({ type: 'confirm-result', id, approved })
            },
            timer,
          })
          myConfirms.push(id)
          emit({ type: 'confirm', id, name, summary, callId })
        }),
    })
  } finally {
    clearInterval(heartbeat)
    if (!closed) res.end()
  }
}

/* ---------- 启动 ---------- */

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`)
  const path = url.pathname

  if (!applyCors(req, res)) {
    sendJson(res, 403, { error: '仅允许本机页面访问' })
    return
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }

  // 闪卡静态资源：/cards/NN/ 开头的 GET 走独立托管，不进 API 路由表
  if (req.method === 'GET' && path.startsWith('/cards/')) {
    void handleCards(res, decodeURIComponent(path)).catch(() => {
      if (!res.headersSent) sendJson(res, 500, { error: '读取闪卡资源失败' })
    })
    return
  }

  const route = `${req.method} ${path}`
  if (restoring && path.startsWith('/api/')) {
    sendJson(res,503,{error:'正在恢复数据库，请稍后重试'})
    return
  }
  if (['POST /api/write','POST /api/migrate','POST /api/chat'].includes(route) || route.startsWith('POST /api/plans/')) {
    activeWriters.add(res)
  }
  try {
    if (path.startsWith('/api/steward/')) {
      const operation = path.slice('/api/steward/'.length)
      if (req.method === 'GET' && operation === 'view') {
        sendJson(res,200,steward.view(Number(url.searchParams.get('projectId'))))
      } else if (req.method === 'POST') {
        activeWriters.add(res)
        void readJson<Record<string, unknown>>(req).then(async body => {
          const id = Number(body.projectId)
          switch(operation) {
            case 'grant': return steward.grant(body)
            case 'disable': return steward.disable(id)
            case 'analyze': return steward.analyze(id,false)
            case 'correct': return steward.correct(id,body)
            case 'decline': return steward.decline(id,body)
            case 'draft': return steward.draft(id,body)
            case 'search': return steward.search(id,body)
            default: throw new Error('未知 AI 管家操作')
          }
        }).then(result => sendJson(res,200,result))
          .catch((e: unknown) => sendJson(res,400,{error:e instanceof Error ? e.message : 'AI 管家请求失败'}))
          .finally(() => activeWriters.delete(res))
      } else sendJson(res,405,{error:'请求方式不支持'})
      return
    }
    if (path === '/api/experiences' || path.startsWith('/api/experiences/')) {
      if (req.method === 'POST') activeWriters.add(res)
      void experiences.handle(req,res,url).finally(() => activeWriters.delete(res))
      return
    }
    if (route.startsWith('POST /api/plans/')) {
      void readJson<Record<string, unknown>>(req).then(body => planOperation(path.slice('/api/plans/'.length), body))
        .then(result => sendJson(res, 200, result))
        .catch((error: unknown) => { if (!res.headersSent) sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) }) })
        .finally(() => activeWriters.delete(res))
      return
    }
    switch (route) {
      case 'GET /api/backups':
        void handleBackup(req,res,'list')
        return
      case 'POST /api/backups':
        void handleBackup(req,res,'create')
        return
      case 'POST /api/backups/preview':
        void handleBackup(req,res,'preview')
        return
      case 'POST /api/backups/restore':
        void handleBackup(req,res,'restore')
        return
      case 'GET /api/health':
        handleHealth(res)
        return
      case 'GET /api/state':
        handleState(res)
        return
      case 'POST /api/migrate':
        void handleMigrate(req, res).catch((e: unknown) => {
          sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) })
        }).finally(()=>activeWriters.delete(res))
        return
      case 'POST /api/write':
        void handleWrite(req, res).catch((e: unknown) => {
          sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) })
        }).finally(()=>activeWriters.delete(res))
        return
      case 'POST /api/calendar/apple':
        void handleAppleCalendar(req, res).catch((e: unknown) => {
          sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) })
        })
        return
      case 'POST /api/chat/confirm':
        void handleConfirm(req, res).catch((e: unknown) => {
          sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) })
        })
        return
      case 'POST /api/llm':
        void handleLlm(req, res).catch((e: unknown) => {
          sendJson(res, 502, { error: e instanceof Error ? e.message : String(e) })
        })
        return
      case 'POST /api/what-now':
        void handleWhatNow(req, res).catch((e: unknown) => {
          sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) })
        })
        return
      case 'POST /api/chat':
        void handleChat(req, res).catch((e: unknown) => {
          if (!res.headersSent) {
            sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) })
          } else {
            res.end()
          }
        }).finally(()=>activeWriters.delete(res))
        return
      default:
        sendJson(res, 404, { error: `未知接口 ${route}` })
    }
  } catch (e) {
    sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) })
  }
})

server.listen(PORT, HOST, () => {
  const autoBackup = () => {
    if (!restoring) void backups.auto().catch((e:unknown)=>console.error('[life-os] 自动备份失败：',e instanceof Error ? e.message : String(e)))
  }
  autoBackup()
  // 服务内日常调度；关闭服务不会遗留额外后台进程。
  const timer = setInterval(autoBackup,60*60*1000)
  timer.unref()
  server.once('close',()=>clearInterval(timer))
  server.once('close',()=>experiences.jobs.stopAll())
  const stewardTimer = setInterval(() => {
    if (!restoring && !activeWriters.size && !experiences.jobs.busy) void steward.tick().catch(() => {})
  },30_000)
  stewardTimer.unref()
  server.once('close',()=>{clearInterval(stewardTimer);steward.stopAll()})
  console.log(`[life-os] 本地服务已启动：http://${HOST}:${PORT}`)
  console.log(`[life-os] 数据库：${DB_PATH}`)
  console.log(`[life-os] 当前数据：${JSON.stringify(counts())}`)
  if (existsSync(CARD_ROOT)) console.log(`[life-os] 生肖闪卡已托管：/cards/NN/ ← ${CARD_ROOT}`)
  else console.warn(`[life-os] 未找到闪卡素材库（${CARD_ROOT}），生肖画像页将无法展示卡片，可用 LIFE_OS_CARD_ROOT 指定`)
})
