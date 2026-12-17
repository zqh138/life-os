import { useEffect, useMemo, useRef, useState } from 'react'
import { loadAiConfig, isAiConfigured, loadWebSearch, saveWebSearch } from '../ai'
import { postConfirm, refreshState, serverHealth, streamChat, type AgentEvent, type ServerCounts } from '../api'

type Bubble =
  | { id: string; kind: 'user'; text: string }
  | { id: string; kind: 'assistant'; text: string; streaming?: boolean }
  | { id: string; kind: 'tool'; name: string; summary: string; ok: boolean }
  | {
      id: string
      kind: 'confirm'
      confirmId: string
      callId?: string
      name: string
      summary: string
      state: 'pending' | 'submitting' | 'approved' | 'saved' | 'failed' | 'uncertain' | 'rejected' | 'expired'
    }
  | { id: string; kind: 'error'; text: string }

const HISTORY_KEY = 'life-os-chat'
const SESSION_KEY = 'life-os-chat-session'
const MAX_HISTORY = 60

const TOOL_LABEL: Record<string, string> = {
  today_summary: '今日概览',
  list_actions: '行动池',
  list_decisions: '决策记录',
  list_principles: '原则库',
  range_stats: '趋势统计',
  checkin_today: '打卡',
  add_action: '新增行动',
  complete_action: '完成行动',
  add_principle: '新增原则',
  add_decision: '记录决策',
  web_search: '联网搜索',
}

/** 对话里的写工具落库成功后，通知所有页面刷新数据 */
const WRITE_TOOLS = new Set(['checkin_today', 'add_action', 'complete_action', 'add_principle', 'add_decision'])

const SUGGESTIONS = [
  '我今天状态怎么样，该做点什么？',
  '帮我打卡：今天心情 4 分，精力 3 分。',
  '提醒我明天下午把方案初稿发出去。',
  '我最近两周有没有变好？',
  '我正在纠结一件事，帮我看看该按哪条原则办。',
]

let seq = 0
function uid(): string {
  seq += 1
  return `b${Date.now().toString(36)}${seq}`
}

function loadHistory(): Bubble[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Bubble[]
    if (!Array.isArray(parsed)) return []
    // 刷新后残留的待审批卡片已无法兑现（连接断了），标记为过期
    return parsed.map((b) =>
      b.kind === 'confirm' && (b.state === 'pending' || b.state==='submitting') ? { ...b, streaming: false, state: 'expired' as const } : b.kind==='confirm' && b.state==='approved' ? {...b,state:'uncertain' as const} : { ...b, streaming: false },
    )
  } catch {
    return []
  }
}

export default function Chat() {
  const [bubbles, setBubbles] = useState<Bubble[]>(loadHistory)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<'checking' | 'up' | 'down'>('checking')
  const [counts, setCounts] = useState<ServerCounts | null>(null)
  const [webSearch, setWebSearch] = useState(loadWebSearch)

  const streamId = useRef<string | null>(null)
  const sessionId = useRef(localStorage.getItem(SESSION_KEY) || 'default')
  const abortRef = useRef<AbortController | null>(null)
  const streamRef = useRef<HTMLDivElement>(null)

  const aiReady = isAiConfigured()

  useEffect(() => {
    serverHealth()
      .then((h) => {
        setStatus('up')
        setCounts(h.counts)
      })
      .catch(() => setStatus('down'))
  }, [])

  useEffect(() => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(bubbles.slice(-MAX_HISTORY)))
    const el = streamRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [bubbles])

  const handleEvent = (e: AgentEvent) => {
    if (e.type === 'delta') {
      const id = streamId.current
      if (!id) {
        const nid = uid()
        streamId.current = nid
        setBubbles((b) => [...b, { id: nid, kind: 'assistant', text: e.text, streaming: true }])
      } else {
        setBubbles((b) =>
          b.map((x) => (x.id === id && x.kind === 'assistant' ? { ...x, text: x.text + e.text } : x)),
        )
      }
      return
    }

    if (e.type === 'tool') {
      const id = streamId.current
      if (id) {
        streamId.current = null
        setBubbles((b) => b.map((x) => (x.id === id && x.kind === 'assistant' ? { ...x, streaming: false } : x)))
      }
      setBubbles((b) => [...b.map((x)=>x.kind==='confirm' && e.callId && x.callId===e.callId ? {...x,state:e.ok ? 'saved' as const:'failed' as const} : x), { id: uid(), kind: 'tool', name: e.name, summary: e.summary, ok: e.ok }])
      if (e.ok && (WRITE_TOOLS.has(e.name) || e.callId)) void refreshState().catch(() => {})
      return
    }

    if (e.type === 'confirm') {
      // 写操作审批：先合上正在流式的气泡，再插入审批卡片
      const sid = streamId.current
      if (sid) {
        streamId.current = null
        setBubbles((b) => b.map((x) => (x.id === sid && x.kind === 'assistant' ? { ...x, streaming: false } : x)))
      }
      setBubbles((b) => [
        ...b,
        { id: uid(), kind: 'confirm', confirmId: e.id, callId:e.callId,name: e.name, summary: e.summary, state: 'pending' },
      ])
      return
    }

    if (e.type === 'confirm-result') {
      setBubbles((b) =>
        b.map((x) =>
          x.kind === 'confirm' && x.confirmId === e.id && (x.state === 'pending' || x.state==='submitting')
            ? { ...x, state: e.approved ? 'approved' : 'rejected' }
            : x,
        ),
      )
      return
    }

    if (e.type === 'assistant') {
      const id = streamId.current
      streamId.current = null
      if (id) {
        setBubbles((b) =>
          b.map((x) => (x.id === id && x.kind === 'assistant' ? { ...x, text: e.text, streaming: false } : x)),
        )
      } else if (e.text) {
        setBubbles((b) => [...b, { id: uid(), kind: 'assistant', text: e.text }])
      }
      return
    }

    if (e.type === 'error') {
      setBubbles((b) => [...b, { id: uid(), kind: 'error', text: e.message }])
    }
  }

  const send = async (text: string) => {
    const q = text.trim()
    if (!q || busy) return
    if (status === 'down') {
      setBubbles((b) => [
        ...b,
        { id: uid(), kind: 'user', text: q },
        { id: uid(), kind: 'error', text: '本机服务没有连上。请在项目目录跑 npm run server，再刷新页面。' },
      ])
      setInput('')
      return
    }

    setBubbles((b) => [...b, { id: uid(), kind: 'user', text: q }])
    setInput('')
    setBusy(true)

    const ctrl = new AbortController()
    const ownSession = sessionId.current
    abortRef.current = ctrl
    try {
      await streamChat(q, loadAiConfig(), webSearch, (e)=>{if(sessionId.current===ownSession) handleEvent(e)}, ctrl.signal,ownSession)
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setBubbles((b) => [
          ...b,
          { id: uid(), kind: 'error', text: err instanceof Error ? err.message : String(err) },
        ])
      }
    } finally {
      if (streamId.current) {
        const id = streamId.current
        streamId.current = null
        setBubbles((b) => b.map((x) => (x.id === id && x.kind === 'assistant' ? { ...x, streaming: false } : x)))
      }
      abortRef.current = null
      setBusy(false)
      setBubbles((b)=>b.map((x)=>x.kind==='confirm' && x.state==='approved' ? {...x,state:'uncertain'} : x))
    }
  }

  const stop = () => {
    abortRef.current?.abort()
  }

  /** 审批结论：先发回后端，再乐观更新卡片；后端说已过期就标过期 */
  const decide = async (confirmId: string, approved: boolean) => {
    setBubbles((b) =>
      b.map((x) =>
        x.kind === 'confirm' && x.confirmId === confirmId && x.state === 'pending'
          ? { ...x, state: 'submitting' }
          : x,
      ),
    )
    try {
      const ok = await postConfirm(confirmId, approved)
      if (!ok) {
        setBubbles((b) =>
          b.map((x) => (x.kind === 'confirm' && x.confirmId === confirmId ? { ...x, state: 'expired' } : x)),
        )
      }
    } catch {
      setBubbles((b) =>
        b.map((x) => (x.kind === 'confirm' && x.confirmId === confirmId ? { ...x, state: 'expired' } : x)),
      )
    }
  }

  const clear = () => {
    if (busy) return
    sessionId.current = crypto.randomUUID()
    localStorage.setItem(SESSION_KEY,sessionId.current)
    setBubbles([])
  }

  const empty = bubbles.length === 0

  const statusText = useMemo(() => {
    if (status === 'checking') return '正在连接本机服务…'
    if (status === 'down') return '本机服务未启动'
    return counts
      ? `已连接 · 原则 ${counts.principles} / 决策 ${counts.decisions} / 行动 ${counts.actions} / 打卡 ${counts.checkins}`
      : '已连接'
  }, [status, counts])

  return (
    <div className="chat-layout">
      <section className="chat-left">
        <div className="chat-bar">
          <span className={`dot dot-${status}`} />
          <span className="chat-status">{statusText}</span>
          <div className="chat-bar-actions">
            {bubbles.length > 0 && (
              <button className="btn btn-sm btn-ghost" disabled={busy} onClick={clear}>
                开始新对话
              </button>
            )}
          </div>
        </div>

        {!aiReady && (
          <div className="err">
            还没配置 AI 接口，对话无法工作。先到「设置」页填好 baseURL / API Key / 模型名。
          </div>
        )}

        <div className={`chat-stream${empty ? ' is-empty' : ''}`} ref={streamRef}>
          {empty && (
            <div className="chat-welcome">
              <div className="chat-welcome-title">跟系统说一句话</div>
              <div className="chat-welcome-sub">
                它能看到你的原则、决策、行动和打卡记录，会先查数据再回答。
              </div>
              <div className="chat-sugs">
                {SUGGESTIONS.map((s) => (
                  <button key={s} className="chat-sug" onClick={() => send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {bubbles.map((b) => {
            if (b.kind === 'user') {
              return (
                <div className="bubble-row right" key={b.id}>
                  <div className="bubble bubble-user">{b.text}</div>
                </div>
              )
            }
            if (b.kind === 'assistant') {
              return (
                <div className="bubble-row" key={b.id}>
                  <div className="bubble bubble-ai">
                    {b.text}
                    {b.streaming && <span className="caret" />}
                  </div>
                </div>
              )
            }
            if (b.kind === 'confirm') {
              return (
                <div className="bubble-row" key={b.id}>
                  <div className={`confirm-card confirm-${b.state}`}>
                    <div className="confirm-head">
                      <span className="confirm-badge">写入审批</span>
                      <span className="confirm-tool">{TOOL_LABEL[b.name] ?? b.name}</span>
                    </div>
                    <div className="confirm-summary">{b.summary}</div>
                    {b.state === 'pending' ? (
                      <div className="confirm-actions">
                        <button className="btn btn-sm btn-primary" onClick={() => void decide(b.confirmId, true)}>
                          批准
                        </button>
                        <button className="btn btn-sm btn-ghost" onClick={() => void decide(b.confirmId, false)}>
                          拒绝
                        </button>
                      </div>
                    ) : (
                      <div className="confirm-verdict">
                        {b.state==='saved' ? '✓ 执行成功，已落库' : b.state==='failed' ? '✕ 写入失败，查看执行错误' : b.state==='submitting' ? '正在提交审批…' : b.state === 'approved' ? '已批准，等待执行结果…' : b.state==='uncertain' ? '执行结果未确认，请检查记录再重试' : b.state === 'rejected' ? '✕ 已拒绝，未改动' : '— 已过期（连接中断）'}
                      </div>
                    )}
                  </div>
                </div>
              )
            }
            if (b.kind === 'tool') {
              return (
                <div className="bubble-row" key={b.id}>
                  <div className={`tool-chip${b.ok ? '' : ' tool-chip-fail'}`}>
                    <span className="tool-name">{TOOL_LABEL[b.name] ?? b.name}</span>
                    <span className="tool-sum">{b.summary}</span>
                  </div>
                </div>
              )
            }
            return (
              <div className="bubble-row" key={b.id}>
                <div className="bubble bubble-err">{b.text}</div>
              </div>
            )
          })}
        </div>

        <form
          className="chat-input"
          onSubmit={(e) => {
            e.preventDefault()
            void send(input)
          }}
        >
          <button
            type="button"
            className="btn btn-sm"
            style={
              webSearch
                ? { borderColor: 'var(--brand)', color: 'var(--brand)', flex: '0 0 auto' }
                : { flex: '0 0 auto' }
            }
            title="联网搜索：开启后 AI 可以查询互联网公开信息（必应），仅搜索词会发出"
            onClick={() =>
              setWebSearch((v) => {
                saveWebSearch(!v)
                return !v
              })
            }
          >
            {webSearch ? '联网·开' : '联网·关'}
          </button>
          <textarea
            value={input}
            placeholder="问系统任何关于你自己的事…（Enter 发送，Shift+Enter 换行）"
            rows={1}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void send(input)
              }
            }}
          />
          {busy ? (
            <button type="button" className="btn btn-danger-ghost" onClick={stop}>
              停止
            </button>
          ) : (
            <button type="submit" className="btn btn-primary" disabled={!input.trim()}>
              发送
            </button>
          )}
        </form>
      </section>
    </div>
  )
}
