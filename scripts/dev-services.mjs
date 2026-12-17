import { createServer } from 'node:net'

export function portFree(port) {
  return new Promise((ok) => {
    const probe = createServer()
    probe.once('error', () => ok(false))
    probe.once('listening', () => probe.close(() => ok(true)))
    probe.listen(port, '127.0.0.1')
  })
}

/** 只复用确认为本项目的服务；未知占用绝不结束或绕到新端口。 */
export async function serviceState(kind, port, dbPath) {
  if (await portFree(port)) return 'missing'
  try {
    const base = `http://127.0.0.1:${port}`
    const response = await fetch(`${base}${kind === 'api' ? '/api/health' : '/'}`, { signal: AbortSignal.timeout(2000) })
    if (!response.ok) return 'conflict'
    if (kind === 'api') {
      const body = await response.json()
      return body.ok === true && body.dbPath === dbPath ? 'ready' : 'conflict'
    }
    const html = await response.text()
    if (!html.includes('<title>人生系统</title>') || !html.includes('/src/main.tsx')) return 'conflict'
    const vite = await fetch(`${base}/@vite/client`, { signal: AbortSignal.timeout(2000) })
    return vite.ok && (await vite.text()).includes('WebSocket') ? 'ready' : 'conflict'
  } catch {
    return 'conflict'
  }
}
