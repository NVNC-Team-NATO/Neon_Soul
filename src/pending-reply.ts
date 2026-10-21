import { parseCompanionReply } from './conversation-metadata'
import { usePersonaStore } from './store/usePersonaStore'

export interface PendingReply {
  aborter: AbortController
  personaId: string
  conversationRevision: number
  generatedContent: string
}

/** Interrupted output stays in history, but never completes a turn or awards affinity. */
export function saveIncompleteReply(request: PendingReply, incompleteLabel: string): void {
  const state = usePersonaStore.getState()
  if (
    state.currentPersona.id !== request.personaId ||
    state.conversationRevision !== request.conversationRevision
  ) return
  const partial = parseCompanionReply(request.generatedContent)
  if (!partial.content) return
  state.addMessage(
    'construct',
    `${partial.content}\n\n${incompleteLabel}`,
    state.currentPersona.avatarType === 'argnori' ? partial.expression : undefined,
  )
}

/** Detach before aborting so the async catch cannot save the same output a second time. */
export function stopPendingReplyForViewChange<Request extends PendingReply>(
  activeRequest: { current: Request | null },
  incompleteLabel: string,
): boolean {
  const request = activeRequest.current
  if (!request) return false
  activeRequest.current = null
  request.aborter.abort()
  saveIncompleteReply(request, incompleteLabel)
  return true
}
