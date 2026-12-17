import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { serviceState } from './dev-services.mjs'

async function server(t, handler) {
  const app = createServer(handler)
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => { app.closeAllConnections(); app.close(resolve) }))
  return app.address().port
}

test('free port needs a service', async (t) => {
  const port = await server(t, (_, res) => res.end())
  // Release a temporary port before exercising the actual TCP probe.
  const unused = createServer()
  await new Promise((resolve) => unused.listen(0, '127.0.0.1', resolve))
  const free = unused.address().port
  await new Promise((resolve) => unused.close(resolve))
  assert.equal(await serviceState('api', free, '/project/data/life-os.db'), 'missing')
  assert.equal(await serviceState('api', port, '/project/data/life-os.db'), 'conflict')
})

test('reuse only the backend with this exact SQLite path', async (t) => {
  const dbPath = '/project/data/life-os.db'
  const port = await server(t, (_, res) => res.end(JSON.stringify({ ok: true, dbPath })))
  assert.equal(await serviceState('api', port, dbPath), 'ready')
  assert.equal(await serviceState('api', port, '/other/data/life-os.db'), 'conflict')
})

test('frontend must be Life OS and a live Vite app', async (t) => {
  const port = await server(t, (req, res) => res.end(req.url === '/@vite/client' ? 'const socket = new WebSocket()' : '<title>人生系统</title><script src="/src/main.tsx"></script>'))
  assert.equal(await serviceState('web', port), 'ready')
  const other = await server(t, (_, res) => res.end('<title>another app</title>'))
  assert.equal(await serviceState('web', other), 'conflict')
})
