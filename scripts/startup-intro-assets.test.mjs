import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Original generated PNG, decoded to RGBA. Protect details AND alpha, not just file dimensions.
const SOURCE_PIXELS_SHA256 = '03a541187af4213bd5a47a4ad03c58008d2be26317978ea1e42f3eb93f0d61de'

test('开场实际引用的人物素材完整保留原始像素与透明度', () => {
  const component = readFileSync(new URL('../src/components/StartupIntro.tsx', import.meta.url), 'utf8')
  const asset = component.match(/<img src="(\/intro\/[^"]+)"/)
  assert.ok(asset, '找不到实际使用的开场人物素材')
  const directory = mkdtempSync(join(tmpdir(), 'life-os-intro-pixels-'))
  try {
    const decoded = join(directory, 'portrait.rgba')
    const result = spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', [
      '-v', 'error', '-i', fileURLToPath(new URL(`../public${asset[1]}`, import.meta.url)),
      '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo', decoded,
    ], { timeout: 15000, encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr || String(result.error))
    const pixels = readFileSync(decoded)
    assert.equal(pixels.length, 1086 * 1448 * 4)
    assert.equal(createHash('sha256').update(pixels).digest('hex'), SOURCE_PIXELS_SHA256,
      '素材转码损失了人物细节或透明度；请从原件重新无损转换')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
