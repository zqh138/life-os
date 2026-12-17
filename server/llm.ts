export interface LlmConfig {
  baseURL: string
  apiKey: string
  model: string
}

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: ToolCall[]
  tool_call_id?: string
}

export interface ChatResult {
  content: string
  toolCalls: ToolCall[]
}

interface DeltaToolCall {
  index?: number
  id?: string
  function?: { name?: string; arguments?: string }
}

/**
 * 流式调一次 /chat/completions。
 * 文本增量通过 onDelta 实时回调；工具调用按 index 分片拼接后返回。
 */
export async function chatStream(
  cfg: LlmConfig,
  messages: LlmMessage[],
  tools: unknown[] | undefined,
  onDelta: (text: string) => void,
): Promise<ChatResult> {
  const base = cfg.baseURL.replace(/\/+$/, '')
  const body: Record<string, unknown> = {
    model: cfg.model,
    temperature: 0.4,
    stream: true,
    messages,
  }
  if (tools && tools.length > 0) {
    body.tools = tools
    body.tool_choice = 'auto'
  }

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey.trim()}`,
    },
    body: JSON.stringify(body),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`AI 接口返回 HTTP ${res.status}：${text.slice(0, 300)}`)
  }
  if (!res.body) throw new Error('AI 接口没有返回流式响应体')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  const acc = new Map<number, ToolCall>()

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    // SSE 以空行分隔事件；\n\n 与 \r\n\r\n 都要兼容
    let sep: number
    while ((sep = findSeparator(buffer)) !== -1) {
      const raw = buffer.slice(0, sep)
      buffer = buffer.slice(sep).replace(/^(\r?\n){2}/, '')
      const payload = raw
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .join('')
      if (!payload || payload === '[DONE]') continue

      let chunk: {
        choices?: { delta?: { content?: string | null; tool_calls?: DeltaToolCall[] } }[]
      }
      try {
        chunk = JSON.parse(payload)
      } catch {
        continue
      }
      const delta = chunk.choices?.[0]?.delta
      if (!delta) continue
      if (delta.content) {
        content += delta.content
        onDelta(delta.content)
      }
      for (const tc of delta.tool_calls ?? []) {
        const i = tc.index ?? 0
        const cur = acc.get(i) ?? {
          id: tc.id ?? `call_${i}`,
          type: 'function' as const,
          function: { name: '', arguments: '' },
        }
        if (tc.id) cur.id = tc.id
        if (tc.function?.name) cur.function.name += tc.function.name
        if (tc.function?.arguments) cur.function.arguments += tc.function.arguments
        acc.set(i, cur)
      }
    }
  }

  const toolCalls = [...acc.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v)
    .filter((t) => t.function.name)

  return { content: content.trim(), toolCalls }
}

/** 找到 SSE 事件分隔符位置（兼容 \n\n 与 \r\n\r\n） */
function findSeparator(buf: string): number {
  const a = buf.indexOf('\n\n')
  const b = buf.indexOf('\r\n\r\n')
  if (a === -1) return b
  if (b === -1) return a
  return Math.min(a, b)
}

/**
 * 非流式调一次 /chat/completions，返回回复文本。
 * 浏览器侧的 AI 功能经本机后端转发调用，规避跨域与本机网络代理问题。
 */
export async function chatOnce(cfg: LlmConfig, system: string, user: string): Promise<string> {
  const base = cfg.baseURL.replace(/\/+$/, '')

  const post = async (): Promise<Response> => {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.4,
        stream: false,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`AI 接口返回 HTTP ${res.status}：${text.slice(0, 300)}`)
    }
    return res
  }

  // 连接层错误（如 undici 复用已关闭的 keep-alive 连接）自动重试一次；
  // HTTP 4xx/5xx 不重试，直接把错误文本抛出。
  let res: Response
  try {
    res = await post()
  } catch (e) {
    if (!(e instanceof Error) || e.message.startsWith('AI 接口返回 HTTP')) throw e
    await new Promise((r) => setTimeout(r, 400))
    res = await post()
  }

  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
  return data.choices?.[0]?.message?.content?.trim() ?? ''
}