import type { ExpressionName } from './expressions'

export interface ExpressionSnapshot {
  expression: ExpressionName
  mode: 'automatic' | 'manual' | 'head-pat'
}

/** Manual choices take priority; head pats briefly override automatic replies. */
export class ExpressionManager {
  private automatic: ExpressionName = '00_Default'
  private manual: ExpressionName | null = null
  private patting = false
  private current: ExpressionSnapshot = { expression: '00_Default', mode: 'automatic' }
  private changedAt = 0
  private disposed = false
  private pending: ReturnType<typeof setTimeout> | undefined
  private idle: ReturnType<typeof setTimeout> | undefined
  private pat: ReturnType<typeof setTimeout> | undefined

  constructor(private changed: (snapshot: ExpressionSnapshot) => void, private now = Date.now) {}

  snapshot(): ExpressionSnapshot { return { ...this.current } }

  request(expression: ExpressionName) {
    if (this.disposed) return
    this.automatic = expression
    clearTimeout(this.idle)
    this.idle = setTimeout(() => {
      this.automatic = '00_Default'
      this.refresh(true)
    }, 13_000)
    this.refresh(false)
  }

  select(expression: ExpressionName | null) {
    if (this.disposed) return
    this.manual = expression
    this.refresh(true)
  }

  headPat() {
    if (this.disposed) return
    this.patting = true
    clearTimeout(this.pat)
    this.pat = setTimeout(() => {
      this.patting = false
      this.refresh(true)
    }, 2_500)
    this.refresh(true)
  }

  reset() {
    if (this.disposed) return
    clearTimeout(this.idle)
    clearTimeout(this.pat)
    this.manual = null
    this.automatic = '00_Default'
    this.patting = false
    this.refresh(true)
  }

  private refresh(immediate: boolean) {
    clearTimeout(this.pending)
    if (this.disposed) return
    const next: ExpressionSnapshot = this.manual
      ? { expression: this.manual, mode: 'manual' }
      : this.patting
        ? { expression: '13_Happy', mode: 'head-pat' }
        : { expression: this.automatic, mode: 'automatic' }
    const wait = !immediate && next.mode === 'automatic' && this.current.expression !== '00_Default'
      ? 3_000 - (this.now() - this.changedAt)
      : 0
    if (wait > 0) {
      this.pending = setTimeout(() => this.refresh(true), wait)
      return
    }
    if (next.expression === this.current.expression && next.mode === this.current.mode) return
    if (next.expression !== this.current.expression) this.changedAt = this.now()
    this.current = next
    this.changed(this.snapshot())
  }

  dispose() {
    this.disposed = true
    clearTimeout(this.pending)
    clearTimeout(this.idle)
    clearTimeout(this.pat)
  }
}
