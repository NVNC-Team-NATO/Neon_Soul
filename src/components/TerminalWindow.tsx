import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowUp, AudioLines, FolderOpen, LoaderCircle, Paperclip, ShieldCheck, Wrench } from 'lucide-react'
import { desktop } from '../desktop'
import { parseExpressionReply } from '../live2d/expressions'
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

interface ActiveRequest {
  aborter: AbortController
  personaId: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function requestAgent(
  systemPrompt: string,
  turns: AgentTurn[],
  locale: Locale,
  signal: AbortSignal,
): Promise<AgentReply> {
  const workspace = await desktop.getWorkspace()
  signal.throwIfAborted()
  const latestOperatorTurn = [...turns].reverse().find((turn) => turn.role === 'user')
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      systemPrompt,
      messages: turns,
      locale,
      workspaceActive: workspace.selected,
      operatorInput: latestOperatorTurn?.role === 'user' ? latestOperatorTurn.content : undefined,
    }),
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

function truncateToolResult(value: string): string {
  const maximumLength = 2_800
  return value.length > maximumLength ? `${value.slice(0, maximumLength)}\n[Tool output truncated]` : value
}

async function runLocalTool(
  call: AgentToolCall,
  assertActive: () => void,
  switchPersona: (personaId: string) => void,
): Promise<string> {
  assertActive()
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
    switchPersona(target.id)
    return JSON.stringify({ success: true, activePersona: target.name, theme: target.theme })
  }

  if (call.function.name === 'workspace_status') {
    return JSON.stringify(await desktop.getWorkspace())
  }

  if (call.function.name === 'list_workspace_files') {
    const relativePath = args.path === undefined ? '.' : args.path
    if (typeof relativePath !== 'string') return JSON.stringify({ error: 'path must be a string.' })
    return JSON.stringify(await desktop.listWorkspaceFiles(relativePath))
  }

  if (call.function.name === 'read_workspace_file') {
    if (typeof args.path !== 'string') return JSON.stringify({ error: 'path is required.' })
    const approved = window.confirm(
      `Allow NEON_SOUL to read this file and provide its content to the AI?\n\n${args.path}`,
    )
    assertActive()
    if (!approved) return JSON.stringify({ canceled: true, message: 'The operator denied this file read.' })
    const result = await desktop.readWorkspaceFile(args.path)
    return truncateToolResult(JSON.stringify(result))
  }

  if (call.function.name === 'write_workspace_file') {
    if (typeof args.path !== 'string' || typeof args.content !== 'string') {
      return JSON.stringify({ error: 'path and content are required.' })
    }
    if (args.content.length > 24_000) return JSON.stringify({ error: 'File content exceeds the 24 KB agent limit.' })
    const approved = window.confirm(
      `Allow NEON_SOUL to write this file?\n\n${args.path}\n\nThis will replace any existing content.`,
    )
    assertActive()
    if (!approved) return JSON.stringify({ canceled: true, message: 'The operator denied this file write.' })
    return JSON.stringify(await desktop.writeWorkspaceFile(args.path, args.content))
  }

  if (call.function.name === 'run_workspace_command') {
    if (typeof args.command !== 'string') return JSON.stringify({ error: 'command is required.' })
    const approved = window.confirm(
      `Allow NEON_SOUL to run this PowerShell command in the selected project folder?\n\n${args.command}`,
    )
    assertActive()
    if (!approved) return JSON.stringify({ canceled: true, message: 'The operator denied this command.' })
    return truncateToolResult(JSON.stringify(await desktop.runWorkspaceCommand(args.command)))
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

function requestedWorkspaceDirectory(message: string): string | null {
  if (/(?:桌面|desktop)/i.test(message)) return 'Desktop'
  if (/(?:文档|documents?)/i.test(message)) return 'Documents'
  if (/(?:下载|downloads?)/i.test(message)) return 'Downloads'
  if (/(?:项目|代码|工作区|project|code|workspace)/i.test(message)) return 'CURRENT_PROJECT'
  return null
}

function isDirectoryListingRequest(message: string): boolean {
  return /(?:查看|列出|有哪些|目录|文件|list|show|files?|folder)/i.test(message)
}

function formatWorkspaceListing(directory: string, files: Awaited<ReturnType<typeof desktop.listWorkspaceFiles>>['files']): string {
  const lines = files.slice(0, 100).map((file) => `${file.type === 'directory' ? '[DIR]' : '[FILE]'} ${file.path}`)
  const truncated = files.length > lines.length ? '\n[Output truncated after 100 entries]' : ''
  return `LOCAL DIRECTORY SCAN // ${directory}\n${lines.join('\n') || '[EMPTY DIRECTORY]'}${truncated}`
}

export function TerminalWindow({ locale }: TerminalWindowProps) {
  const [draft, setDraft] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [agentWorking, setAgentWorking] = useState(false)
  const [agentState, setAgentState] = useState<'checking' | 'ready' | 'missing' | 'offline'>('checking')
  const [errorMessage, setErrorMessage] = useState('')
  const [workspaceRoot, setWorkspaceRoot] = useState<string | null>(null)
  const messageEndRef = useRef<HTMLDivElement>(null)
  const sendingRef = useRef(false)
  const activeRequestRef = useRef<ActiveRequest | null>(null)
  const messages = usePersonaStore((state) => state.messages)
  const currentPersona = usePersonaStore((state) => state.currentPersona)
  const buildSystemPrompt = usePersonaStore((state) => state.buildSystemPrompt)
  const addMessage = usePersonaStore((state) => state.addMessage)
  const recordOperatorInteraction = usePersonaStore((state) => state.recordOperatorInteraction)
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key)

  useEffect(() => {
    const unsubscribe = usePersonaStore.subscribe((state) => {
      const request = activeRequestRef.current
      if (!request || state.currentPersona.id === request.personaId) return
      request.aborter.abort()
      activeRequestRef.current = null
      sendingRef.current = false
      setAgentWorking(false)
      setIsSending(false)
      setErrorMessage('')
    })
    return () => {
      unsubscribe()
      activeRequestRef.current?.aborter.abort()
      activeRequestRef.current = null
    }
  }, [])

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
    desktop.getWorkspace()
      .then((workspace) => setWorkspaceRoot(workspace.root))
      .catch((error: unknown) => console.error('NEON_SOUL workspace lookup failed:', error))
  }, [])

  const selectWorkspace = async () => {
    try {
      const workspace = await desktop.selectWorkspace()
      setWorkspaceRoot(workspace.root)
    } catch (error) {
      console.error('NEON_SOUL workspace selection failed:', error)
      setErrorMessage(error instanceof Error ? error.message : t('agentRequestError'))
    }
  }

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, isSending, agentWorking, errorMessage])

  const injectData = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const payload = draft.trim()
    if (!payload || sendingRef.current) return
    const request: ActiveRequest = {
      aborter: new AbortController(),
      personaId: usePersonaStore.getState().currentPersona.id,
    }
    activeRequestRef.current = request
    const assertActive = () => {
      if (
        activeRequestRef.current !== request ||
        request.aborter.signal.aborted ||
        usePersonaStore.getState().currentPersona.id !== request.personaId
      ) {
        throw new DOMException('The active persona changed.', 'AbortError')
      }
    }
    const switchPersona = (personaId: string) => {
      assertActive()
      // A requested tool switch continues this turn under the selected persona.
      request.personaId = personaId
      usePersonaStore.getState().syncPersona(personaId, true)
      assertActive()
    }
    sendingRef.current = true
    setIsSending(true)
    setAgentWorking(false)
    setErrorMessage('')

    const conversation: AgentTurn[] = [{ role: 'user', content: payload }]
    addMessage('operator', payload)
    recordOperatorInteraction(payload)
    setDraft('')

    try {
      const requestedDirectory = requestedWorkspaceDirectory(payload)
      let workspaceListing = ''
      if (requestedDirectory) {
        try {
          const result = await desktop.listWorkspaceFiles(requestedDirectory)
          assertActive()
          if (isDirectoryListingRequest(payload)) {
            addMessage('construct', formatWorkspaceListing(requestedDirectory, result.files))
            return
          }
          const listing = JSON.stringify(result.files.slice(0, 100)).slice(0, 6_000)
          workspaceListing = `\n\nThe operator requested ${requestedDirectory}. The local application already listed this directory:\n${listing}\nAnswer from this listing, then offer to inspect a selected text file.`
        } catch (error) {
          assertActive()
          console.error('NEON_SOUL workspace listing failed:', error)
        }
      }

      assertActive()
      let reply = await requestAgent(
        `${buildSystemPrompt()}${workspaceListing}`,
        conversation,
        locale,
        request.aborter.signal,
      )
      assertActive()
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
          assertActive()
          const toolResult = await runLocalTool(toolCall, assertActive, switchPersona)
          assertActive()
          conversation.push({ role: 'tool', tool_call_id: toolCall.id, content: toolResult })
        }
        setAgentWorking(false)
        reply = await requestAgent(
          usePersonaStore.getState().buildSystemPrompt(),
          conversation,
          locale,
          request.aborter.signal,
        )
        assertActive()
      }

      const finalReply: { content: string; expression?: string } = usePersonaStore.getState().currentPersona.avatarType === 'argnori'
        ? parseExpressionReply(reply.content)
        : { content: reply.content.trim() }
      if (!finalReply.content) throw new Error('DeepSeek returned an empty reply. Please try again.')
      assertActive()
      addMessage('construct', finalReply.content, finalReply.expression)
    } catch (error) {
      if (
        activeRequestRef.current !== request ||
        request.aborter.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) return
      const detail = error instanceof Error ? error.message : t('agentRequestError')
      setErrorMessage(detail)
      console.error('NEON_SOUL agent request failed:', error)
    } finally {
      if (activeRequestRef.current === request) {
        activeRequestRef.current = null
        setAgentWorking(false)
        setIsSending(false)
        sendingRef.current = false
      }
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
        <button
          className={`workspace-button ${workspaceRoot ? 'workspace-selected' : ''}`}
          onClick={() => void selectWorkspace()}
          title={workspaceRoot ?? t('selectWorkspace')}
          type="button"
        >
          <FolderOpen size={14} /> {workspaceRoot ? t('workspaceSelected') : t('selectWorkspace')}
        </button>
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
