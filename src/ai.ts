export interface AiConfig {
  baseURL: string
  apiKey: string
  model: string
}

const STORAGE_KEY = 'life-os-ai-config'

const DEFAULT_CONFIG: AiConfig = {
  baseURL: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
}

export function loadAiConfig(): AiConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_CONFIG }
    return { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<AiConfig>) }
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

export function saveAiConfig(cfg: AiConfig) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg))
}

export function isAiConfigured(): boolean {
  return loadAiConfig().apiKey.trim().length > 0
}

const SEARCH_KEY = 'life-os-web-search'

/** 联网搜索开关：只在用户显式打开时，对话才允许访问互联网 */
export function loadWebSearch(): boolean {
  return localStorage.getItem(SEARCH_KEY) === '1'
}

export function saveWebSearch(on: boolean) {
  localStorage.setItem(SEARCH_KEY, on ? '1' : '0')
}

/**
 * 调用 OpenAI 兼容接口（/chat/completions），返回回复文本。
 * 经本机后端 /api/llm 同源转发：无浏览器跨域问题，也不受本机出网代理影响。
 */
export async function aiChat(system: string, user: string, signal?: AbortSignal): Promise<string> {
  const cfg = loadAiConfig()
  if (!cfg.apiKey.trim()) throw new Error('尚未配置 AI 接口，请先到「设置」填写 API Key')
  const res = await fetch('/api/llm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ system, user, ai: cfg }),
    signal,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    const msg = (body as { error?: string } | null)?.error ?? `AI 请求失败（HTTP ${res.status}）`
    throw new Error(msg)
  }
  const data = (await res.json()) as { content?: string }
  return (data.content ?? '').trim()
}

/**
 * 让模型返回结构化数据。
 * 模型经常把 JSON 包在 ```json 代码块里、或前后加一句解释，这里都容忍：
 * 先剥代码块，再取第一个 { 到最后一个 } 之间的内容。
 */
export async function aiChatJson<T>(system: string, user: string, signal?: AbortSignal): Promise<T> {
  const raw = await aiChat(system, user, signal)
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(raw)
  const text = (fenced ? fenced[1] : raw).trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) throw new Error('AI 没有返回可解析的结果，请重试')
  try {
    return JSON.parse(text.slice(start, end + 1)) as T
  } catch {
    throw new Error('AI 返回的不是合法 JSON，请重试')
  }
}
