import { chromium } from 'playwright'
import fs from 'node:fs'
import zlib from 'node:zlib'

const OUT = '/tmp/orbit-check.png'
const logs = []
const errors = []

function pngStats(buf) {
  let pos = 8
  let width = 0, height = 0, bitDepth = 0, colorType = 0
  const idat = []
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      bitDepth = data[8]
      colorType = data[9]
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    pos += 12 + len
  }
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0
  if (!channels || bitDepth !== 8) return null
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const out = Buffer.alloc(height * stride)
  let rp = 0
  for (let y = 0; y < height; y++) {
    const filter = raw[rp++]
    for (let x = 0; x < stride; x++) {
      const cur = raw[rp + x]
      const a = x >= channels ? out[y * stride + x - channels] : 0
      const b = y > 0 ? out[(y - 1) * stride + x] : 0
      const c = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0
      let val
      if (filter === 0) val = cur
      else if (filter === 1) val = cur + a
      else if (filter === 2) val = cur + b
      else if (filter === 3) val = cur + ((a + b) >> 1)
      else {
        const p = a + b - c
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        val = cur + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)
      }
      out[y * stride + x] = val & 0xff
    }
    rp += stride
  }
  let sum = 0, n = 0, bright = 0, colorful = 0
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = y * stride + x * channels
      const r = out[i], g = out[i + 1], b2 = out[i + 2]
      const v = (r + g + b2) / 3
      sum += v
      n++
      if (v > 55) bright++
      if (Math.max(r, g, b2) - Math.min(r, g, b2) > 26) colorful++
    }
  }
  return { width, height, avg: +(sum / n).toFixed(2), brightRatio: +(bright / n).toFixed(4), colorRatio: +(colorful / n).toFixed(4) }
}

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`))
page.on('pageerror', (e) => errors.push(String(e)))

await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
await page.evaluate(() => localStorage.setItem('life-os-page', 'orbit'))
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(6000)

const info = await page.evaluate(() => {
  const stage = document.querySelector('.orbit-stage')
  const canvas = stage ? stage.querySelector('canvas') : null
  const gl = canvas ? canvas.getContext('webgl2') || canvas.getContext('webgl') : null
  return {
    hasStage: !!stage,
    stageSize: stage ? [stage.clientWidth, stage.clientHeight] : null,
    canvasCount: stage ? stage.querySelectorAll('canvas').length : 0,
    canvasAttr: canvas ? [canvas.width, canvas.height] : null,
    labelCount: document.querySelectorAll('.orbit-label').length,
    ringLabelCount: document.querySelectorAll('.orbit-ring-label').length,
    title: document.querySelector('.orbit-title')?.textContent?.trim() ?? null,
    stats: document.querySelector('.orbit-stats')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    glLost: gl ? gl.isContextLost() : null,
    fallback: document.querySelector('.orbit-fallback')?.textContent?.trim() ?? null,
  }
})

await page.screenshot({ path: OUT })
const shot = fs.readFileSync(OUT)

console.log(JSON.stringify({
  info,
  pixels: pngStats(shot),
  errors,
  consoleErrors: logs.filter((l) => l.startsWith('[error]') || l.startsWith('[warning]')).slice(0, 25),
  consoleAll: logs.slice(0, 25),
}, null, 2))

await browser.close()