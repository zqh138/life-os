#!/usr/bin/env node
/**
 * 一键启动 life-os：补齐缺少的服务，Ctrl+C 只退出本次启动的进程。
 *
 * 不用 concurrently 之类的工具，是因为项目约定零第三方依赖，
 * node:child_process 自己管两个子进程足够了。
 * 核对端口上的本项目服务再复用；未知占用报错，不结束已有进程或悄悄换端口。
 */
import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serviceState } from './dev-services.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const WEB_PORT = 5173
const API_PORT = Number(process.env.PORT ?? 8787)

const NO_COLOR = process.env.NO_COLOR || !process.stdout.isTTY
const paint = (code, s) => (NO_COLOR ? s : `\u001b[${code}m${s}\u001b[0m`)
const dim = (s) => paint('2', s)
const cyan = (s) => paint('36', s)
const magenta = (s) => paint('35', s)
const green = (s) => paint('32', s)
const red = (s) => paint('31', s)

const dbPath = resolve(ROOT, 'data', 'life-os.db')
const [webState, apiState] = await Promise.all([
  serviceState('web', WEB_PORT, dbPath), serviceState('api', API_PORT, dbPath),
])
if (webState === 'conflict' || apiState === 'conflict') {
  console.error(red(`✗ 端口被未知或未就绪服务占用：${webState === 'conflict' ? WEB_PORT : API_PORT}。未关闭任何已有进程。`))
  process.exit(1)
}

const children = []
let shuttingDown = false
let startupTimer

function launch(label, color, args) {
  // detached：让子进程自成进程组。node --watch 会再 fork 一个孙进程跑真代码，
  // 只 kill 直接子进程的话，孙进程会变成孤儿继续占着端口。
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  children.push(child)

  // 两边输出按行加前缀，否则日志会糊成一团分不清谁是谁
  const tag = color(`[${label}]`)
  for (const [stream, out] of [
    [child.stdout, process.stdout],
    [child.stderr, process.stderr],
  ]) {
    let rest = ''
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => {
      const lines = (rest + chunk).split('\n')
      rest = lines.pop() ?? ''
      for (const line of lines) out.write(`${tag} ${line}\n`)
    })
  }

  child.on('exit', (code, signal) => {
    if (shuttingDown) return
    const why = signal ? `信号 ${signal}` : `退出码 ${code}`
    console.error(red(`✗ ${label} 已退出（${why}），正在收掉另一个进程…`))
    void shutdown(code ?? 1)
  })
}

const alive = (c) => c.exitCode === null && c.signalCode === null

/**
 * 杀整个进程组（负号），连带 --watch 拉起来的孙进程一起收掉。
 * 这里不能用 alive() 短路：直接子进程先死时 signalCode 已经置位，
 * 但它 fork 出来的孙进程还在组里活着，照样得收。
 */
function killTree(child, signal) {
  try {
    process.kill(-child.pid, signal)
  } catch {
    // 进程组已经没了（比如组长先退），退回杀单个
    if (alive(child)) child.kill(signal)
  }
}

async function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  clearTimeout(startupTimer)

  for (const c of children) killTree(c, 'SIGTERM')

  // 给它们一点时间自己收尾，赖着不走就强杀
  const kids = children.filter(alive)
  const exited = Promise.all(kids.map((c) => new Promise((r) => c.once('exit', r))))
  await Promise.race([exited, new Promise((r) => setTimeout(r, 1500))])
  for (const c of children) killTree(c, 'SIGKILL')

  process.exit(code)
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    if (shuttingDown) return
    console.log(dim('\n· 收到退出信号，正在关闭前后端…'))
    void shutdown(0)
  })
}

if (apiState === 'missing') launch('api', magenta, ['--watch', 'server/index.ts'])
else console.log(dim('· 复用已运行的本项目后端，不接管其生命周期'))
if (webState === 'missing') launch('web', cyan, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(WEB_PORT), '--strictPort'])
else console.log(dim('· 复用已运行的本项目前端，不接管其生命周期'))

startupTimer = setTimeout(() => {
  console.error(red('✗ 30 秒内服务未就绪，关闭本次启动的进程；已有服务保持不变。'))
  void shutdown(1)
}, 30000)
while (!shuttingDown) {
  const states = await Promise.all([serviceState('web', WEB_PORT, dbPath), serviceState('api', API_PORT, dbPath)])
  if (states.every((state) => state === 'ready')) break
  await new Promise((done) => setTimeout(done, 200))
}
clearTimeout(startupTimer)
if (!shuttingDown) {
  console.log('')
  console.log(`  ${green('life-os 已就绪')}`)
  console.log(`  前端  ${cyan(`http://localhost:${WEB_PORT}`)}`)
  console.log(`  后端  ${magenta(`http://127.0.0.1:${API_PORT}`)}`)
  console.log(dim('  保持此终端运行；Ctrl+C 只停止本次启动的服务。'))
  console.log('')
  if (process.argv.includes('--open')) spawn('open', [`http://localhost:${WEB_PORT}/`], { stdio: 'ignore' })
}
