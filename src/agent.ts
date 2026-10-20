export interface AgentToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export type AgentTurn =
  | { role: 'user' | 'assistant'; content: string | null; tool_calls?: AgentToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

export interface AgentReply {
  content: string
  toolCalls: AgentToolCall[]
  finishReason: 'stop' | 'tool_calls' | 'length'
  interruptedToolCall?: boolean
}

interface AgentTaskOptions {
  prompt: string
  history?: AgentTurn[]
  signal: AbortSignal
  request: (turns: AgentTurn[]) => Promise<AgentReply>
  runTool: (call: AgentToolCall) => Promise<string>
  onWorking: (working: boolean) => void
  onContent: (content: string) => void
}

export async function runAgentTask(options: AgentTaskOptions): Promise<string> {
  const history = options.history?.slice() ?? []
  const exchanges: AgentTurn[][] = []
  const output: string[] = []
  let interruptedAttempts = 0
  while (true) {
    options.signal.throwIfAborted()
    const reply = await options.request([
      ...history,
      { role: 'user', content: options.prompt },
      ...exchanges.flat(),
    ])
    options.signal.throwIfAborted()

    if (reply.finishReason === 'length' && (reply.interruptedToolCall || reply.toolCalls.length > 0 || !reply.content)) {
      interruptedAttempts += 1
      if (interruptedAttempts > 3) {
        throw new Error('The provider repeatedly truncated generation before a usable result. No incomplete tool calls were executed.')
      }
      exchanges.push([{
        role: 'user',
        content: 'Your previous generation reached the output limit and was discarded. No tools from that response ran. Return one small tool call at a time. For files, write at most 2,000 characters per call, then use append: true in later calls. Do not repeat previously successful actions.',
      }])
      continue
    }
    interruptedAttempts = 0

    if (reply.finishReason === 'length') {
      if (output.at(-1) === reply.content) {
        throw new Error('The provider repeated the previous continuation without making progress.')
      }
      output.push(reply.content)
      options.onContent(output.join(''))
      exchanges.push([
        { role: 'assistant', content: reply.content },
        { role: 'user', content: 'The response reached the single-generation output limit. Continue exactly after the end of the preceding text, without repeating it, adding a preamble, or restarting the answer. Earlier text is already saved. Finish the remaining task.' },
      ])
      continue
    }

    if (reply.toolCalls.length === 0) {
      if (!reply.content.trim()) throw new Error('The provider returned an empty final reply.')
      output.push(reply.content)
      const content = output.join('')
      options.onContent(content)
      return content
    }

    options.onWorking(true)
    const exchange: AgentTurn[] = [{
      role: 'assistant',
      content: reply.content || null,
      tool_calls: reply.toolCalls,
    }]
    for (const call of reply.toolCalls) {
      options.signal.throwIfAborted()
      const content = await options.runTool(call)
      options.signal.throwIfAborted()
      exchange.push({ role: 'tool', tool_call_id: call.id, content })
    }
    exchanges.push(exchange)
    options.onWorking(false)
  }
}
