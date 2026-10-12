import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowUp, AudioLines, LoaderCircle, Paperclip, ShieldCheck, Wrench } from 'lucide-react'
import { usePersonaStore } from '../store/usePersonaStore'
import { translate, type Locale } from '../i18n'
import type { Persona, TerminalMessage } from '../types'

interface TerminalWindowProps {
  locale: Locale
}

interface AgentToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

type AgentTurn =
  | { role: 'user' | 'assistant'; content: string | null; tool_calls?: AgentToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

interface AgentReply {
  content: string
  toolCalls: AgentToolCall[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function requestAgent(
  systemPrompt: string,
  turns: AgentTurn[],
  locale: Locale,
): Promise<AgentReply> {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ systemPrompt, messages: turns, locale }),
  })

  const result: unknown = await response.json()
  if (!isRecord(result)) throw new Error('Invalid response from the agent service.')
  if (!response.ok) {
    throw new Error(typeof result.error === 'string' ? result.error : 'The agent request failed.')
  }

  const rawToolCalls = result.toolCalls
  if (!Array.isArray(rawToolCalls)) throw new Error('Invalid tool response from the agent service.')
  const toolCalls: AgentToolCall[] = []
  for (const call of rawToolCalls) {
    if (!isRecord(call) || !isRecord(call.function)) {
      throw new Error('The agent returned a malformed tool call.')
    }
    const { id, type } = call
    const { name, arguments: args } = call.function
    if (
      typeof id !== 'string' ||
      type !== 'function' ||
      typeof name !== 'string' ||
      typeof args !== 'string'
    ) {
      throw new Error('The agent returned a malformed tool call.')
    }
    toolCalls.push({ id, type, function: { name, arguments: args } })
  }
  if (toolCalls.length > 6) throw new Error('The agent returned too many tool calls.')
  if (typeof result.content !== 'string') throw new Error('The agent returned an empty response.')
  return { content: result.content, toolCalls }
}

function runLocalTool(call: AgentToolCall): string {
  const agentStore = usePersonaStore.getState()
  let args: Record<string, unknown>
  try {
    const parsedArgs: unknown = JSON.parse(call.function.arguments)
    if (!isRecord(parsedArgs)) return JSON.stringify({ error: 'Tool arguments must be an object.' })
    args = parsedArgs
  } catch {
    return JSON.stringify({ error: 'Tool arguments were not valid JSON.' })
  }

  if (call.function.name === 'get_neural_status') {
    const { currentPersona, syncRate, themeConfig } = agentStore
    return JSON.stringify({
      activePersona: currentPersona.name,
      theme: currentPersona.theme,
      visualProfile: themeConfig.label,
      syncRate,
      aiProvider: 'DeepSeek',
    })
  }

  if (call.function.name === 'list_personas') {
    return JSON.stringify({
      personas: agentStore.personas.map(({ id, name, theme, status }) => ({ id, name, theme, status })),
      activePersonaId: agentStore.currentPersona.id,
    })
  }

  if (call.function.name === 'switch_persona') {
    if (typeof args.personaId !== 'string') return JSON.stringify({ error: 'personaId is required.' })
    const target: Persona | undefined = agentStore.personas.find(
      (persona) => persona.id === args.personaId,
    )
    if (!target) return JSON.stringify({ error: 'That persona is not contained in this vault.' })
    agentStore.syncPersona(target.id, true)
    return JSON.stringify({ success: true, activePersona: target.name, theme: target.theme })
  }

  return JSON.stringify({ error: 'This tool is not available.' })
}

function displayMessage(message: TerminalMessage, locale: Locale, currentName: string): string {
  if (locale === 'en') return message.content
  const labels = {
    'Signal acquired. I was starting to think the whole city forgot how to listen.': 'initialGreeting',
    'Tell me what you came here carrying, operator.': 'initialQuestion',
    'New memory detected. Give me a second to find the edges.': 'importedGreeting',
  } as const
  if (message.content in labels) {
    return translate(locale, labels[message.content as keyof typeof labels])
  }
  if (message.content.startsWith('Protocol overwritten. ') && message.content.endsWith(' is back on the line.')) {
    return `${translate(locale, 'overwritePrefix')}${currentName}${translate(locale, 'overwriteSuffix')}`
  }
  return message.content
}

export function TerminalWindow({ locale }: TerminalWindowProps) {
  const [draft, setDraft] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [agentWorking, setAgentWorking] = useState(false)
  const [agentState, setAgentState] = useState<'checking' | 'ready' | 'missing' | 'offline'>('checking')
  const [errorMessage, setErrorMessage] = useState('')
  const messageEndRef = useRef<HTMLDivElement>(null)
  const sendingRef = useRef(false)
  const messages = usePersonaStore((state) => state.messages)
  const currentPersona = usePersonaStore((state) => state.currentPersona)
  const buildSystemPrompt = usePersonaStore((state) => state.buildSystemPrompt)
  const addMessage = usePersonaStore((state) => state.addMessage)
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key)

  useEffect(() => {
    const aborter = new AbortController()
    const refreshAgentState = () => {
      fetch('/api/health', { signal: aborter.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error('Agent service unavailable.')
          const health: unknown = await response.json()
          if (!isRecord(health) || typeof health.configured !== 'boolean') {
            throw new Error('Invalid agent health response.')
          }
          setAgentState(health.configured ? 'ready' : 'missing')
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === 'AbortError') return
          setAgentState('offline')
        })
    }
    refreshAgentState()
    window.addEventListener('neon-soul-config-updated', refreshAgentState)
    return () => {
      aborter.abort()
      window.removeEventListener('neon-soul-config-updated', refreshAgentState)
    }
  }, [])

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, isSending, agentWorking, errorMessage])

  const injectData = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const payload = draft.trim()
    if (!payload || sendingRef.current) return
    sendingRef.current = true
    setIsSending(true)
    setAgentWorking(false)
    setErrorMessage('')

    const conversation: AgentTurn[] = messages.map((message) => ({
      role: message.sender === 'operator' ? 'user' : 'assistant',
      content: message.content,
    }))
    conversation.push({ role: 'user', content: payload })
    addMessage('operator', payload)
    setDraft('')

    try {
      let reply = await requestAgent(buildSystemPrompt(), conversation, locale)
      let toolRounds = 0

      while (reply.toolCalls.length > 0) {
        toolRounds += 1
        if (toolRounds > 4) throw new Error('The agent reached its tool-call limit. Please try a simpler request.')
        setAgentWorking(true)
        conversation.push({
          role: 'assistant',
          content: reply.content || null,
          tool_calls: reply.toolCalls,
        })

        for (const toolCall of reply.toolCalls) {
          const toolResult = runLocalTool(toolCall)
          conversation.push({ role: 'tool', tool_call_id: toolCall.id, content: toolResult })
        }
        setAgentWorking(false)
        reply = await requestAgent(usePersonaStore.getState().buildSystemPrompt(), conversation, locale)
      }

      const finalReply = reply.content.trim()
      if (!finalReply) throw new Error('DeepSeek returned an empty reply. Please try again.')
      addMessage('construct', finalReply)
    } catch (error) {
      const detail = error instanceof Error ? error.message : t('agentRequestError')
      setErrorMessage(detail)
      console.error('NEON_SOUL agent request failed:', error)
    } finally {
      setAgentWorking(false)
      setIsSending(false)
      sendingRef.current = false
    }
  }

  const isBusy = isSending
  const connectionLabel = agentState === 'checking'
    ? t('agentThinking')
    : agentState === 'ready'
      ? t('agentReady')
      : agentState === 'missing'
        ? t('agentOffline')
        : t('agentUnavailable')

  return (
    <section className="terminal-panel" aria-label={locale === 'zh' ? '神经对话终端' : 'Neural chat terminal'}>
      <div className="terminal-header">
        <div className="section-kicker"><span className="live-dot" /> {t('liveChannel')}</div>
        <div className={`terminal-header-right ${agentState === 'ready' ? 'agent-connected' : 'agent-disconnected'}`}>
          <ShieldCheck size={16} /> {connectionLabel}
        </div>
      </div>
      <div className="conversation" aria-live="polite">
        <div className="conversation-date">{t('today')} 03:42:19</div>
        {messages.map((message) => (
          <article className={`message message-${message.sender}`} key={message.id}>
            <div className="message-avatar">{message.sender === 'construct' ? 'N' : '>'}</div>
            <div className="message-body">
              <div className="message-meta">
                <span>{message.sender === 'construct' ? currentPersona.name : t('operator')}</span>
                <time>{message.time}</time>
              </div>
              <p>{displayMessage(message, locale, currentPersona.name)}</p>
            </div>
          </article>
        ))}
        {isBusy && (
          <div className="agent-progress" role="status">
            {agentWorking ? <Wrench size={15} /> : <LoaderCircle className="agent-spinner" size={15} />}
            <span>{agentWorking ? t('agentWorking') : t('agentThinking')}</span>
          </div>
        )}
        {errorMessage && (
          <div className="agent-error" role="alert">
            <strong>{agentState === 'missing' ? t('agentOffline') : t('agentRequestError')}</strong>
            <span>{agentState === 'missing' ? t('agentSetupError') : errorMessage}</span>
          </div>
        )}
        <div ref={messageEndRef} />
      </div>
      <form className="command-form" onSubmit={injectData}>
        <div className="command-input-row">
          <span className="command-prefix" aria-hidden="true">&gt;_</span>
          <input
            aria-label={t('neuralInput')}
            autoComplete="off"
            disabled={isBusy}
            maxLength={1200}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t('awaitingInput')}
            value={draft}
          />
          <button className="icon-button" type="button" aria-label={t('attachHologram')} disabled>
            <Paperclip size={17} />
          </button>
          <button className="send-button" type="submit" aria-label={t('transmit')} disabled={isBusy || !draft.trim()}>
            {isBusy ? <LoaderCircle className="agent-spinner" size={17} /> : <ArrowUp size={18} />}
          </button>
        </div>
        <div className="input-footer">
          <span><AudioLines size={16} /> {agentState === 'ready' ? t('agentMode') : t('localSimulation')}</span>
          <span>{draft.length}/1200</span>
        </div>
      </form>
    </section>
  )
}
