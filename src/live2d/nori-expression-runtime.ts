import { usePersonaStore } from '../store/usePersonaStore'
import type { TerminalMessage } from '../types'
import { ExpressionManager, type ExpressionSnapshot } from './expression-manager'
import { isExpressionName, type ExpressionName } from './expressions'

type ExpressionListener = (snapshot: ExpressionSnapshot) => void
type ExpressionStore = Pick<typeof usePersonaStore, 'subscribe'>

function unchangedMessage(left: TerminalMessage, right: TerminalMessage | undefined): boolean {
  if (!right) return false
  const fields = new Set([...Object.keys(left), ...Object.keys(right)])
  return [...fields].every((field) => Object.is(Reflect.get(left, field), Reflect.get(right, field)))
}

/** Own expression timing independently of whether a full model or small head is mounted. */
export class NoriExpressionRuntime {
  private readonly manager: ExpressionManager
  private readonly listeners = new Set<ExpressionListener>()
  private readonly unsubscribeStore: () => void
  private disposed = false

  constructor(store: ExpressionStore = usePersonaStore, now = Date.now) {
    this.manager = new ExpressionManager((snapshot) => {
      for (const listener of this.listeners) listener({ ...snapshot })
    }, now)
    // Initial/seeded history is intentionally not scanned or replayed.
    this.unsubscribeStore = store.subscribe((state, previous) => {
      if (this.disposed) return
      if (
        state.personas !== previous.personas ||
        state.currentPersona.id !== previous.currentPersona.id ||
        state.conversationRevision !== previous.conversationRevision
      ) {
        this.manager.reset()
        return
      }
      if (state.messages === previous.messages) return
      if (
        state.messages.length < previous.messages.length ||
        previous.messages.some((message, index) => !unchangedMessage(message, state.messages[index]))
      ) {
        this.manager.reset()
        return
      }
      const seen = new Set(previous.messages.map(({ id }) => id))
      for (const message of state.messages.slice(previous.messages.length)) {
        if (seen.has(message.id)) continue
        seen.add(message.id)
        if (message.sender !== 'construct' || (message.personaId !== 'nori' && message.personaId !== 'argnori')) continue
        this.manager.request(isExpressionName(message.expression) ? message.expression : '00_Default')
      }
    })
  }

  snapshot(): ExpressionSnapshot { return this.manager.snapshot() }

  subscribe(listener: ExpressionListener): () => void {
    if (this.disposed) return () => {}
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  select(expression: ExpressionName | null): void { this.manager.select(expression) }
  reset(): void { this.manager.reset() }
  headPat(): void { this.manager.headPat() }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.unsubscribeStore()
    this.manager.dispose()
    this.listeners.clear()
  }
}

let sharedRuntime: NoriExpressionRuntime | undefined

export function getNoriExpressionRuntime(): NoriExpressionRuntime {
  return sharedRuntime ??= new NoriExpressionRuntime()
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    sharedRuntime?.dispose()
    sharedRuntime = undefined
  })
}
