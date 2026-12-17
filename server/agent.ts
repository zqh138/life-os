import { counts, logMessage, logToolCall, recentMessages } from './db.ts'
import { chatStream, type LlmConfig, type LlmMessage } from './llm.ts'
import { TOOL_MAP, WEB_SEARCH_TOOL, toolSchemas, type Tool } from './tools.ts'
import type { Panel } from './tools.ts'

export type AgentEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool'; name: string; args: unknown; summary: string; ok: boolean; panel?: Panel; callId?: string }
  | { type: 'confirm'; id: string; name: string; summary: string; callId: string }
  | { type: 'confirm-result'; id: string; approved: boolean }
  | { type: 'assistant'; text: string; panels: Panel[] }
  | { type: 'error'; message: string }
  | { type: 'done' }

const MAX_ROUNDS = 4

function nowStr(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  const week = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()]
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} 周${week} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function buildSystem(search: boolean): string {
  const c = counts()
  const sections = [
    '你是「人生系统」的总控助手，替用户看管他的个人数据库，并基于里面的数据回答问题、给建议、记录变化。',
    '',
    '## 你的数据',
    `- 原则库 ${c.principles} 条：用户的处事原则，决策时的依据`,
    `- 决策记录 ${c.decisions} 条：历史决策的问题、结论与理由`,
    `- 行动池 ${c.actions} 条（其中待办 ${c.actionsTodo} 条）`,
    `- 每日打卡 ${c.checkins} 天：心情与精力 1-5 分`,
    '- 实验闭环：原则有草稿/实验中/正式/归档的生命周期，决策可转成实验（假设→预期→实际结果）；用 list_experiments 查询进行中与到期的实验。',
    '',
    '## 工具使用规范',
    '- 凡是涉及用户具体数据的问题，必须先调用工具取数，不要凭空猜测，也不要编造数字。',
    '- 一次可以并行调用多个工具；能一次问清就别来回试探。',
    '- 如果用户问的事和数据无关（闲聊、常识、写作），直接回答，不要硬调工具。',
    '',
    '## 主动记录（写工具）',
    '- 用户的话里包含状态变化时，主动调用写工具落库，不要只动嘴：',
    '  · 提到今天心情/精力/状态 → checkin_today',
    '  · 提到要做、打算做、提醒我做 → add_action',
    '  · 提到做完了、搞定了 → complete_action',
    '  · 说以后要怎么做事、立下规矩 → add_principle',
    '  · 说决定了、选定了 → add_decision',
    '  · 说某条原则转正 / 归档 / 实验顺延 → review_principle',
    '  · 说实验结果出来了、复盘某个决定 → record_experiment_result',
    '- 写工具执行前会向用户弹审批卡片，批准后才落库。调用前用半句话说清你要记什么；被拒绝了就翻篇，不要反复重试同一写入。',
    '- 会影响决策结论的关键事实不足时，先提出最多3个具体问题再给建议，不能编造目标、成本或约束；不要为无关细节追问。',
    '- 默认只把正式原则作为决策依据；草稿、实验和归档都不当作已验证规则。',
    '',
    '## 回答风格',
    '- 中文，简洁，直接给结论，不堆客套话。',
    '- 引用数据时给出具体数字，不要只说「还不错」。',
    '- 用户遇到犹豫的事时，先查他的原则库，用他自己的原则给出倾向性建议。',
    '- 不要用 Markdown 标题和表格，用短段落和短列表即可。',
  ]
  if (search) {
    sections.push(
      '',
      '## 联网搜索（用户已开启）',
      '- 需要最新资讯、外部资料或用户明确要求搜索时，调用 web_search 工具。',
      '- 用搜索结果回答时，用一句话注明来源（站点名即可），并把「互联网信息」与「用户的个人数据」区分开。',
      '- 搜索结果只是摘要，可能不准；不确定就直说，别把搜索到的内容当成用户的数据来引用。',
    )
  }
  sections.push('', `## 当前时间\n${nowStr()}`)
  return sections.join('\n')
}

export interface ConfirmRequest {
  callId: string
  name: string
  args: Record<string, unknown>
  summary: string
}

export interface RunOptions {
  sessionId: string
  text: string
  cfg: LlmConfig | null
  /** 用户在前端开启联网搜索时，本轮挂上 web_search 工具 */
  search?: boolean
  emit: (e: AgentEvent) => void
  /** 写工具审批闸门：resolve(true) 才执行 */
  confirm: (req: ConfirmRequest) => Promise<boolean>
}

export async function runAgent({ sessionId, text, cfg, search = false, emit, confirm }: RunOptions): Promise<void> {
  const userMsgId = logMessage(sessionId, 'user', text)

  if (!cfg || !cfg.apiKey.trim()) {
    emit({
      type: 'error',
      message: '尚未配置 AI 接口。请到「设置」页填写 baseURL / API Key / 模型名，再回来对话。',
    })
    emit({ type: 'done' })
    return
  }

  // 可用工具表：联网工具只在用户开启时挂载，防止模型在用户不知情时访问外网
  const available: Map<string, Tool> = new Map(TOOL_MAP)
  if (search) available.set(WEB_SEARCH_TOOL.name, WEB_SEARCH_TOOL)

  const history = recentMessages(sessionId, 12)
  const messages: LlmMessage[] = [
    { role: 'system', content: buildSystem(search) },
    ...history.map((m): LlmMessage => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
    })),
  ]

  const panels: Panel[] = []
  let answer = ''

  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const res = await chatStream(cfg, messages, toolSchemas(search), (t) => emit({ type: 'delta', text: t }))

      if (res.content) answer = res.content

      if (res.toolCalls.length === 0) break

      messages.push({
        role: 'assistant',
        content: res.content || null,
        tool_calls: res.toolCalls,
      })

      for (const call of res.toolCalls) {
        const tool = available.get(call.function.name)
        let args: Record<string, unknown> = {}
        try {
          args = call.function.arguments ? JSON.parse(call.function.arguments) : {}
        } catch {
          args = {}
        }

        if (!tool) {
          const message = `未知工具 ${call.function.name}`
          messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify({ error: message }) })
          logToolCall(userMsgId, call.function.name, args, { error: message }, false)
          emit({ type: 'tool', name: call.function.name, args, summary: message, ok: false })
          continue
        }

        if (tool.write) {
          const summary = tool.describe ? tool.describe(args) : `执行 ${call.function.name}`
          const approved = await confirm({ callId:call.id, name: call.function.name, args, summary })
          if (!approved) {
            messages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: JSON.stringify({ error: '用户拒绝了这次写入，未落库' }),
            })
            logToolCall(userMsgId, call.function.name, args, { rejected: true }, false)
            continue
          }
        }

        try {
          const result = await tool.run(args)
          if (result.panel) panels.push(result.panel)
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify(result.data),
          })
          logToolCall(userMsgId, call.function.name, args, result.data, true)
          emit({
            type: 'tool',
            name: call.function.name,
            args,
            summary: result.summary,
            ok: true,
            panel: result.panel,
            callId:call.id,
          })
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e)
          messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify({ error: message }) })
          logToolCall(userMsgId, call.function.name, args, { error: message }, false)
          emit({ type: 'tool', callId:call.id,name: call.function.name, args, summary: `执行失败：${message}`, ok: false })
        }
      }
    }

    if (!answer) {
      answer = panels.length
        ? '数据已经取出来了，看右侧面板。如果你想让我进一步判断，把问题问得更具体一点。'
        : '我没能生成回复，换个说法再试一次？'
    }

    logMessage(sessionId, 'assistant', answer)
    emit({ type: 'assistant', text: answer, panels })
    emit({ type: 'done' })
  } catch (e) {
    emit({ type: 'error', message: e instanceof Error ? e.message : String(e) })
    emit({ type: 'done' })
  }
}
