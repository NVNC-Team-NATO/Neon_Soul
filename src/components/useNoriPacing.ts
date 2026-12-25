import { idleNotes } from '../personas/nori-history'
import { useEffect, useRef } from 'react'
import { canSpeak } from '../personas/nori-pacing'
import { usePersonaStore } from '../store/usePersonaStore'
import { desktop } from '../desktop'
import type { Locale } from '../i18n'

export function useNoriPacing(locale: Locale, busy: boolean) {
  const enabled = usePersonaStore((s) => s.currentPersona.id === 'nori' && s.noriLife.proactive)
  const messages = usePersonaStore((s) => s.messages)
  const revision = usePersonaStore((s) => s.conversationRevision)
  const tail = useRef<number | undefined>(undefined)
  useEffect(() => {
    const cancel = () => window.clearTimeout(tail.current)
    window.addEventListener('neon-soul-before-view-change', cancel)
    return () => {
      cancel()
      window.removeEventListener('neon-soul-before-view-change', cancel)
    }
  }, [])
  useEffect(() => {
    if (!enabled || busy || !desktop.isElectron) return
    const controller = new AbortController()
    const visible = () =>
      document.visibilityState === 'visible' &&
      document.hasFocus() &&
      !document.querySelector('[role="dialog"]')
    const attempt = async () => {
      const state = usePersonaStore.getState()
      const now = Date.now()
      if (!visible() || state.messages !== messages || !canSpeak(state.noriLife, messages, now)) return
      // Reserve before calling. Failures and intentional silence also consume today's attempt.
      state.updateLife((l) => ({ ...l, lastAttempt: now }))
      try {
        const response = await fetch('/api/nori/idle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ locale, notes: idleNotes(state.noriLife, messages, now) }),
          signal: controller.signal,
        })
        if (!response.ok) return
        const { content } = await response.json()
        const current = usePersonaStore.getState()
        if (
          controller.signal.aborted ||
          !visible() ||
          current.currentPersona.id !== 'nori' ||
          !current.noriLife.proactive ||
          current.messages !== messages ||
          current.conversationRevision !== revision
        )
          return
        if (
          typeof content === 'string' &&
          content.trim() &&
          !messages.slice(-30).some((m) => m.content === content)
        )
          current.addMessage('construct', content)
      } catch {
        /* An idle thought is optional. */
      }
    }
    const timer = window.setInterval(() => void attempt(), 60000)
    const stop = () => {
      window.clearInterval(timer)
      controller.abort()
    }
    window.addEventListener('neon-soul-before-view-change', stop)
    return () => {
      stop()
      window.removeEventListener('neon-soul-before-view-change', stop)
    }
  }, [enabled, busy, messages, locale, revision])

  return (turnId: string, extra?: string) => {
    window.clearTimeout(tail.current)
    if (!extra) return
    tail.current = window.setTimeout(
      () => {
        const current = usePersonaStore.getState()
        if (
          current.currentPersona.id === 'nori' &&
          current.conversationRevision === revision &&
          current.messages.at(-1)?.turnId === turnId
        )
          current.addMessage('construct', extra)
      },
      Math.min(2200, 720 + extra.length * 42),
    )
  }
}
