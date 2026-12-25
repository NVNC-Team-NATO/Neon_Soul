import { noriHistory } from '../personas/nori-history'
import { dialogueParts, diaryExcerpt } from '../personas/nori-pacing'
import { useNoriPacing } from './useNoriPacing'
import { useImperativeHandle, type Ref, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp, AudioLines, FolderOpen, LoaderCircle, Paperclip, ScanSearch, ShieldCheck, Square, Wrench } from 'lucide-react'
import { runAgentTask, type AgentToolCall, type AgentTurn, type AgentReply } from '../agent'
import { parseCompanionReply } from '../conversation-metadata'
import { desktop } from '../desktop'
import { isNoriConstructMessage } from '../nori-narrative'
import { resolveNoriReplyExpression } from '../nori-reply-expression'
import { saveIncompleteReply, stopPendingReplyForViewChange, type PendingReply } from '../pending-reply'
import { noriGreeting } from '../personas/nori'
import { usePersonaStore } from '../store/usePersonaStore'
import { translate, type Locale } from '../i18n'
import type { Persona, TerminalMessage } from '../types'
import { NoriMessage } from './NoriMessage'
import './NoriMessage.css'

interface TerminalWindowProps {
  diaryRef?: Ref<() => void>
  locale: Locale
  presentation?: 'panel' | 'pet'
  composerAdornment?: ReactNode
}

interface NotebookTurn {
  read: boolean
  written: boolean
  diary?: string
}

interface ActiveRequest extends PendingReply {
  turnId: string
}

type ScreenScan = { phase: 'selecting' } | { phase: 'analyzing' } | { phase: 'done' | 'error'; text: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function requestAgent(
  systemPrompt: string,
  turns: AgentTurn[],
  locale: Locale,
  signal: AbortSignal,
  initialRound: boolean,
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
      noriNotebook: !!window.neonSoulDesktop?.noriPage && usePersonaStore.getState().currentPersona.id === 'nori',
      messages: turns,
      locale,
      workspaceActive: workspace.selected,
      workspacePermissionMode: workspace.permissionMode,
      initialRound,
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
  const finishReason = result.finishReason
  if (finishReason !== 'stop' && finishReason !== 'tool_calls' && finishReason !== 'length') {
    throw new Error('The provider stopped generation without completing the response.')
  }
  if (finishReason === 'length' && rawToolCalls.length > 0) {
    return { content: '', toolCalls: [], finishReason, interruptedToolCall: true }
  }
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
  if (finishReason === 'tool_calls' && toolCalls.length === 0) {
    throw new Error('The provider returned a tool finish reason without any tool calls.')
  }
  return { content: result.content, toolCalls, finishReason }
}

async function runLocalTool(
  call: AgentToolCall,
  assertActive: () => void,
  switchPersona: (personaId: string) => void,
  pages: NotebookTurn,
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

  const action = call.function.name
  if (action === 'save_nori_page' || action === 'read_nori_page') {
    const access = window.neonSoulDesktop?.noriPage
    if (agentStore.currentPersona.id !== 'nori' || !access) return JSON.stringify({ error: 'Notebook unavailable.' })
    const operation = action === 'save_nori_page' ? 'written' : 'read'
    if (pages[operation]) return JSON.stringify({ error: 'One page per action per turn. Finish your reply now.' })
    pages[operation] = true
    const result = await access(action, args)
    assertActive()
    if (result.found && result.id?.startsWith('Diary/')) pages.diary = result.text
    return JSON.stringify(result)
  }

  if (call.function.name === 'get_neural_status') {
    const { currentPersona, affinities, themeConfig } = agentStore
    return JSON.stringify({
      activePersona: currentPersona.name,
      theme: currentPersona.theme,
      visualProfile: themeConfig.label,
      affinity: currentPersona.id === 'nori' && !agentStore.noriLife.showScores ? undefined : affinities[currentPersona.id] ?? 0,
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
    const workspace = await desktop.getWorkspace()
    assertActive()
    const approved = workspace.permissionMode === 'full-access' || window.confirm(
      `Allow NEON_SOUL to read this file and provide its content to the AI?\n\n${args.path}`,
    )
    assertActive()
    if (!approved) return JSON.stringify({ canceled: true, message: 'The operator denied this file read.' })
    const result = await desktop.readWorkspaceFile(args.path)
    return JSON.stringify(result)
  }

  if (call.function.name === 'write_workspace_file') {
    if (typeof args.path !== 'string' || typeof args.content !== 'string') {
      return JSON.stringify({ error: 'path and content are required.' })
    }
    if (args.append !== undefined && typeof args.append !== 'boolean') {
      return JSON.stringify({ error: 'append must be a boolean.' })
    }
    if (args.content.length > 24_000) return JSON.stringify({ error: 'Each file chunk must be at most 24,000 characters. Send smaller chunks, then use append: true.' })
    const workspace = await desktop.getWorkspace()
    assertActive()
    const approved = workspace.permissionMode === 'full-access' || window.confirm(
      `Allow NEON_SOUL to write this file?\n\n${args.path}\n\n${args.append ? 'This will append the next chunk.' : 'This will replace any existing content.'}`,
    )
    assertActive()
    if (!approved) return JSON.stringify({ canceled: true, message: 'The operator denied this file write.' })
    return JSON.stringify(await desktop.writeWorkspaceFile(args.path, args.content, args.append === true))
  }

  if (call.function.name === 'run_workspace_command') {
    if (typeof args.command !== 'string') return JSON.stringify({ error: 'command is required.' })
    const workspace = await desktop.getWorkspace()
    assertActive()
    const approved = workspace.permissionMode === 'full-access' || window.confirm(
      `Allow NEON_SOUL to run this PowerShell command in the selected project folder?\n\n${args.command}`,
    )
    assertActive()
    if (!approved) return JSON.stringify({ canceled: true, message: 'The operator denied this command.' })
    return JSON.stringify(await desktop.runWorkspaceCommand(args.command))
  }

  return JSON.stringify({ error: 'This tool is not available.' })
}

function displayMessage(message: TerminalMessage, locale: Locale, currentName: string): string {
  const content = message.sender === 'construct' ? parseCompanionReply(message.content).content : message.content
  if (locale === 'en') return content
  const labels = {
    'Signal acquired. I was starting to think the whole city forgot how to listen.': 'initialGreeting',
    'Tell me what you came here carrying, operator.': 'initialQuestion',
    'New memory detected. Give me a second to find the edges.': 'importedGreeting',
  } as const
  if (content in labels) {
    return translate(locale, labels[content as keyof typeof labels])
  }
  if (content.startsWith('Protocol overwritten. ') && content.endsWith(' is back on the line.')) {
    return `${translate(locale, 'overwritePrefix')}${currentName}${translate(locale, 'overwriteSuffix')}`
  }
  return content
}

function requestedWorkspaceDirectory(message: string): string | null {
  if (/(?:桌面|desktop)/i.test(message)) return 'Desktop'
  if (/(?:文档|documents?)/i.test(message)) return 'Documents'
  if (/(?:下载|downloads?)/i.test(message)) return 'Downloads'
  if (/(?:项目|代码|工作区|project|code|workspace)/i.test(message)) return 'CURRENT_PROJECT'
  return null
}

function isDirectoryListingRequest(message: string): boolean {
  if (/(?:生成|创建|写入|追加|修改|重构|修复|执行|create|generate|write|append|edit|refactor|fix|run|implement)/i.test(message)) return false
  return /(?:查看|列出|有哪些|目录|文件|list|show|files?|folder)/i.test(message)
}

function formatWorkspaceListing(directory: string, files: Awaited<ReturnType<typeof desktop.listWorkspaceFiles>>['files']): string {
  const lines = files.slice(0, 100).map((file) => `${file.type === 'directory' ? '[DIR]' : '[FILE]'} ${file.path}`)
  const truncated = files.length > lines.length ? '\n[Output truncated after 100 entries]' : ''
  return `LOCAL DIRECTORY SCAN // ${directory}\n${lines.join('\n') || '[EMPTY DIRECTORY]'}${truncated}`
}

export function TerminalWindow({ locale, diaryRef, presentation = 'panel', composerAdornment }: TerminalWindowProps) {
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const [isSending, setIsSending] = useState(false)
  const [agentWorking, setAgentWorking] = useState(false)
  const [partialReply, setPartialReply] = useState('')
  const [agentState, setAgentState] = useState<'checking' | 'ready' | 'missing' | 'offline'>('checking')
  const [errorMessage, setErrorMessage] = useState('')
  const [workspaceRoot, setWorkspaceRoot] = useState<string | null>(null)
  const [screenScan, setScreenScan] = useState<ScreenScan | null>(null)
  const conversationRef = useRef<HTMLDivElement>(null)
  const nearBottomRef = useRef(true)
  const sendingRef = useRef(false)
  useImperativeHandle(diaryRef, () => () => {
    if (sendingRef.current) return
    setDraft(previous => previous || (locale === 'zh' ? '有哪篇日记愿意给我看看吗？' : 'Is there a diary entry you’d like to share with me?'))
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [locale])
  const activeRequestRef = useRef<ActiveRequest | null>(null)
  const screenScanRequest = useRef<AbortController | null>(null)
  const savedMessages = usePersonaStore((state) => state.messages)
  const currentPersona = usePersonaStore((state) => state.currentPersona)
  const noriScore = usePersonaStore((state) => state.affinities.nori ?? 0)
  // Preview a fresh introduction without repopulating a cleared vault until the user replies.
  const messages = useMemo<TerminalMessage[]>(() => {
    if (savedMessages.length || currentPersona.id !== 'nori') return savedMessages
    return [{
      id: 'nori-opening', personaId: 'nori', sender: 'construct', content: noriGreeting(noriScore),
      time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
    }]
  }, [savedMessages, currentPersona.id, noriScore])
  const addMessage = usePersonaStore((state) => state.addMessage)
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key)
  const captureScreen = presentation === 'pet' ? window.neonSoulDesktop?.scanPetScreen : undefined
  const queueFollowUp = useNoriPacing(locale, isSending || !!draft || !!screenScan || agentState !== 'ready')
  const scanBusy = screenScan?.phase === 'selecting' || screenScan?.phase === 'analyzing'

  useEffect(() => {
    const unsubscribe = usePersonaStore.subscribe((state) => {
      const request = activeRequestRef.current
      if (!request || (
        state.currentPersona.id === request.personaId &&
        state.conversationRevision === request.conversationRevision
      )) return
      request.aborter.abort()
      activeRequestRef.current = null
      sendingRef.current = false
      setAgentWorking(false)
      setIsSending(false)
      setPartialReply('')
      setErrorMessage('')
    })
    return () => {
      unsubscribe()
      activeRequestRef.current?.aborter.abort()
      activeRequestRef.current = null
      screenScanRequest.current?.abort()
    }
  }, [])

  useEffect(() => {
    const beforeViewChange = () => {
      if (screenScanRequest.current) {
        screenScanRequest.current.abort()
        screenScanRequest.current = null
        setScreenScan(null)
      }
      if (!stopPendingReplyForViewChange(activeRequestRef, translate(locale, 'agentPartialReply'))) return
      sendingRef.current = false
      setAgentWorking(false)
      setIsSending(false)
      setPartialReply('')
      setErrorMessage('')
    }
    window.addEventListener('neon-soul-before-view-change', beforeViewChange)
    return () => window.removeEventListener('neon-soul-before-view-change', beforeViewChange)
  }, [locale])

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
    const conversation = conversationRef.current
    if (conversation && (nearBottomRef.current || isSending)) conversation.scrollTop = conversation.scrollHeight
  }, [messages, isSending, agentWorking, errorMessage, partialReply, screenScan])

  useEffect(() => {
    nearBottomRef.current = true
    const conversation = conversationRef.current
    if (conversation) conversation.scrollTop = conversation.scrollHeight
  }, [currentPersona.id])

  const scanScreen = async () => {
    if (!captureScreen || screenScanRequest.current) return
    const aborter = new AbortController()
    screenScanRequest.current = aborter
    nearBottomRef.current = true
    setScreenScan({ phase: 'selecting' })
    try {
      const capture = await captureScreen(locale)
      if (aborter.signal.aborted) return
      if (!capture) {
        setScreenScan(screenScan)
        return
      }

      setScreenScan({ phase: 'analyzing' })
      const response = await fetch('/api/nori/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: capture.image, locale }),
        signal: aborter.signal,
      })
      const result: unknown = await response.json()
      aborter.signal.throwIfAborted()
      if (response.ok && isRecord(result) && typeof result.content === 'string' && result.content.trim()) {
        setScreenScan({ phase: 'done', text: result.content.trim() })
      } else {
        const detail = isRecord(result) && typeof result.error === 'string' ? result.error : t('petScanError')
        setScreenScan({ phase: 'error', text: detail })
      }
    } catch {
      if (!aborter.signal.aborted) setScreenScan({ phase: 'error', text: t('petScanError') })
    } finally {
      if (screenScanRequest.current === aborter) screenScanRequest.current = null
    }
  }

  const injectData = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const payload = draft.trim()
    if (!payload || sendingRef.current) return
    const request: ActiveRequest = {
      aborter: new AbortController(),
      personaId: usePersonaStore.getState().currentPersona.id,
      turnId: crypto.randomUUID(),
      conversationRevision: usePersonaStore.getState().conversationRevision,
      generatedContent: '',
    }
    activeRequestRef.current = request
    const assertActive = () => {
      if (
        activeRequestRef.current !== request ||
        request.aborter.signal.aborted ||
        usePersonaStore.getState().currentPersona.id !== request.personaId ||
        usePersonaStore.getState().conversationRevision !== request.conversationRevision
      ) {
        throw new DOMException('The active conversation changed.', 'AbortError')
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
    setPartialReply('')
    setErrorMessage('')

    if (request.personaId === 'nori' && !usePersonaStore.getState().messages.length) {
      addMessage('construct', noriGreeting(noriScore))
    }
    const savedHistory = usePersonaStore.getState().messages
    const context = request.personaId === 'nori'
      ? noriHistory(savedHistory, payload)
      : { history: savedHistory, summary: '' }
    const history: AgentTurn[] = context.history.map(({ sender, content }) => ({
      role: sender === 'operator' ? 'user' : 'assistant',
      content,
    }))
    addMessage('operator', payload)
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
          workspaceListing = `\n\nThe operator requested ${requestedDirectory}. The local application initially listed this directory:\n${listing}\nUse this as initial context, then carry out the requested task with workspace tools. Reinspect current state as needed; this initial listing may become stale.`
        } catch (error) {
          assertActive()
          console.error('NEON_SOUL workspace listing failed:', error)
        }
      }

      assertActive()
      let requestRound = 0
      const pages: NotebookTurn = { read: false, written: false }
      const content = await runAgentTask({
        prompt: payload,
        history,
        signal: request.aborter.signal,
        request: (turns) => requestAgent(
          `${usePersonaStore.getState().buildSystemPrompt()}${context.summary}${workspaceListing}`,
          turns, locale, request.aborter.signal, requestRound++ === 0,
        ),
        runTool: (call) => runLocalTool(call, assertActive, switchPersona, pages),
        onWorking: setAgentWorking,
        onContent: (text) => {
          request.generatedContent = diaryExcerpt(payload, pages.diary, text)
          const visible = parseCompanionReply(request.generatedContent).content
          setPartialReply(request.personaId === 'nori' ? dialogueParts(visible)[0] : visible)
        },
      })

      const finalReply = parseCompanionReply(diaryExcerpt(payload, pages.diary, content))
      if (!finalReply.content) throw new Error('DeepSeek returned an empty reply. Please try again.')
      assertActive()
      const expression = request.personaId === 'nori'
        ? await resolveNoriReplyExpression(finalReply, request.aborter.signal)
        : finalReply.expression
      assertActive()
      const agentStore = usePersonaStore.getState()
      const [first, extra] = request.personaId === 'nori' && requestRound === 1
        ? dialogueParts(finalReply.content) : [finalReply.content]
      agentStore.completeReply(
        request.personaId,
        request.turnId,
        first,
        agentStore.currentPersona.avatarType === 'argnori' ? expression : undefined,
        request.personaId === 'nori' ? finalReply.bond ?? 'ordinary' : finalReply.affinityDelta,
        request.personaId === 'nori' ? finalReply.motion : undefined,
      )
      queueFollowUp(request.turnId, extra)
    } catch (error) {
      if (activeRequestRef.current === request) saveIncompleteReply(request, t('agentPartialReply'))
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
        setPartialReply('')
        sendingRef.current = false
      }
    }
  }

  const stopTask = () => {
    activeRequestRef.current?.aborter.abort()
    setErrorMessage(t('agentStopped'))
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
    <section className={`terminal-panel${presentation === 'pet' ? ' terminal-panel-pet' : ''}`} data-presentation={presentation} aria-label={locale === 'zh' ? '神经对话终端' : 'Neural chat terminal'}>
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
      <div className="conversation" aria-live="polite" ref={conversationRef} onScroll={(event) => {
        const element = event.currentTarget
        nearBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48
      }}>
        <div className="conversation-date">{t('today')} 03:42:19</div>
        {messages.length === 0 && !isBusy && <div className="conversation-empty">
          <strong>{locale === 'zh' ? '新的对话' : 'A fresh conversation'}</strong>
          <span>{locale === 'zh' ? '这里还没有聊天记录，发送消息重新开始。' : 'No chat history here. Send a message to begin.'}</span>
        </div>}
        {messages.map((message) => (
          <article className={`message message-${message.sender}`} key={message.id}>
            <div className="message-avatar">{message.sender === 'construct' ? 'N' : '>'}</div>
            <div className="message-body">
              <div className="message-meta">
                <span>{message.sender === 'construct' ? currentPersona.name : t('operator')}</span>
                <time>{message.time}</time>
              </div>
              {isNoriConstructMessage(message)
                ? <NoriMessage content={displayMessage(message, locale, currentPersona.name)} />
                : <p>{displayMessage(message, locale, currentPersona.name)}</p>}
            </div>
          </article>
        ))}
        {isBusy && (
          <div className="agent-progress" role="status">
            {agentWorking ? <Wrench size={15} /> : <LoaderCircle className="agent-spinner" size={15} />}
            <span>{agentWorking ? t('agentWorking') : t('agentThinking')}</span>
          </div>
        )}
        {isBusy && partialReply && (
          <article className="message message-construct">
            <div className="message-avatar">N</div>
            <div className="message-body">{currentPersona.id === 'nori'
              ? <NoriMessage content={partialReply} />
              : <p>{partialReply}</p>}</div>
          </article>
        )}
        {errorMessage && (
          <div className="agent-error" role="alert">
            <strong>{agentState === 'missing' ? t('agentOffline') : t('agentRequestError')}</strong>
            <span>{agentState === 'missing' ? t('agentSetupError') : errorMessage}</span>
          </div>
        )}
        {screenScan && screenScan.phase !== 'selecting' && (
          <article className="message message-construct">
            <div className="message-body pet-scan-readout" data-phase={screenScan.phase}>
              <div className="pet-scan-heading"><ScanSearch size={13} aria-hidden="true" /> {t('petScanReadout')}</div>
              <p>{screenScan.phase === 'analyzing' ? t('petScanAnalyzing') : screenScan.text}</p>
            </div>
          </article>
        )}
      </div>
      {presentation === 'pet' && composerAdornment}
      <form className="command-form" onSubmit={injectData}>
        <div className="command-input-row">
          <span className="command-prefix" aria-hidden="true">&gt;_</span>
          <input
            ref={inputRef}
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
          {captureScreen && (
            <button
              className="pet-scan-button"
              type="button"
              aria-label={t('petScanRegion')}
              aria-busy={scanBusy}
              title={t('petScanRegion')}
              data-active={scanBusy}
              disabled={scanBusy}
              onClick={() => void scanScreen()}
            >
              <ScanSearch size={16} strokeWidth={2.5} aria-hidden="true" />
            </button>
          )}
          {isBusy ? (
            <button className="send-button" type="button" onClick={stopTask} aria-label={t('stopAgent')} title={t('stopAgent')}>
              <Square size={17} />
            </button>
          ) : (
            <button className="send-button" type="submit" aria-label={t('transmit')} disabled={!draft.trim()}>
              <ArrowUp size={18} />
            </button>
          )}
        </div>
        <div className="input-footer">
          <span><AudioLines size={16} /> {agentState === 'ready' ? t('agentMode') : t('localSimulation')}</span>
          <span>{draft.length}/1200</span>
        </div>
      </form>
    </section>
  )
}
