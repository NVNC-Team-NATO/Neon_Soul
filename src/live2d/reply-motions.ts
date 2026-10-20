import type { Live2DModel, MotionStep } from './engine.js'
import type { ExpressionSnapshot } from './expression-manager'

/** Native reactions shipped in ARGNori.model3.json, never synthetic rig poses. */
export const REPLY_MOTIONS = {
  nod: { group: 'Reactions', index: 0 },
  shake: { group: 'Reactions', index: 1 },
  excited: { group: 'Reactions', index: 2 },
  angry: { group: 'Reactions', index: 3 },
  troubled: { group: 'Reactions', index: 4 },
  dizzy: { group: 'Reactions', index: 5 },
} as const

export type ReplyMotionName = keyof typeof REPLY_MOTIONS

export function isReplyMotion(value: unknown): value is ReplyMotionName {
  return typeof value === 'string' && Object.hasOwn(REPLY_MOTIONS, value)
}

/** A replaced/imported history is not a new reply, even if it contains motions. */
export function appendedConstructReplies<Message extends { id: string; sender: string }>(
  messages: readonly Message[],
  previous: readonly Message[],
): Message[] {
  if (!previous.length || messages.length <= previous.length ||
    previous.some((message, index) => messages[index]?.id !== message.id)) return []
  const seen = new Set(previous.map(({ id }) => id))
  return messages.slice(previous.length).filter((message) => {
    if (seen.has(message.id)) return false
    seen.add(message.id)
    return message.sender === 'construct'
  })
}

type MotionModel = Pick<Live2DModel, 'setIdleSequence' | 'startMotion'>

/** Keep one native reply reaction below explicit user interaction priority. */
export class ReplyMotionController {
  private model: MotionModel | null = null
  private expression: ExpressionSnapshot = { expression: '00_Default', mode: 'automatic' }
  private active: ReplyMotionName | null = null
  private headPatActive = false
  private reducedMotion = false
  private disposed = false
  private generation = 0

  constructor(private changed: (motion: ReplyMotionName | null) => void) {}

  snapshot(): ReplyMotionName | null { return this.active }

  attach(model: MotionModel) {
    if (this.disposed) return
    this.cancel()
    this.model = model
    model.setIdleSequence(this.idle())
  }

  updateExpression(next: ExpressionSnapshot) {
    if (this.disposed) return
    const wasSleeping = this.expression.expression === 'Sleep'
    this.expression = { ...next }
    this.model?.setIdleSequence(this.idle())
    if (this.blocked() && this.active) this.cancel()
    else if (wasSleeping !== (next.expression === 'Sleep')) this.startIdle()
    // Other expression changes must not restart Idle over a live reaction.
  }

  setHeadPatActive(active: boolean) {
    if (this.disposed) return
    this.headPatActive = active
    if (active) this.cancel()
  }

  setReducedMotion(reduced: boolean) {
    if (this.disposed) return
    this.reducedMotion = reduced
    if (reduced) this.cancel()
  }

  request(value: unknown, replyExpression?: ExpressionSnapshot['expression']): boolean {
    // Sleep can still be queued in ExpressionManager's minimum display interval.
    if (replyExpression === 'Sleep') { this.cancel(); return false }
    if (this.disposed || !this.model || this.blocked() || !isReplyMotion(value)) return false
    const generation = ++this.generation
    this.active = value
    this.changed(value)
    try {
      this.model.startMotion({
        steps: { ...REPLY_MOTIONS[value], loop: false },
        onFinish: () => {
          if (this.disposed || this.generation !== generation) return
          this.active = null
          this.changed(null)
          // The engine resumes the current idleSequence after onFinish.
        },
      })
      return true
    } catch {
      if (this.generation === generation) {
        this.active = null
        this.changed(null)
      }
      return false
    }
  }

  cancel() {
    if (this.disposed) return
    this.generation += 1
    if (!this.active) return
    this.active = null
    this.changed(null)
    this.startIdle()
  }

  dispose() {
    this.disposed = true
    this.generation += 1
    this.active = null
    this.model = null
  }

  private idle(): MotionStep {
    return { group: 'Idle', index: this.expression.expression === 'Sleep' ? 1 : 0, loop: true }
  }

  private startIdle() {
    this.model?.startMotion({ steps: this.idle() })
  }

  private blocked() {
    return this.reducedMotion || this.headPatActive ||
      this.expression.mode !== 'automatic' || this.expression.expression === 'Sleep'
  }
}
