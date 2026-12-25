import { currentLife, type NoriLife } from './nori-life'
import { wantsQuiet } from './nori-dialogue'
import type { TerminalMessage } from '../types'

// Split only complete, short dialogue paragraphs. Never cut an action, list or code sample.
export function dialogueParts(text: string) {
  if (text.length > 95 || /[()（）[\]【】*#\x60<>:：]|^\s*[-+\d]/m.test(text)) return [text]
  const parts = text.split(/\r?\n\s*\r?\n/).map((s) => s.trim())
  return parts.length === 2 &&
    parts.every((p) => p.length >= 2 && !p.includes('\n')) &&
    /[。！？!?…~～.]$/.test(parts[0])
    ? parts
    : [text]
}
export function canSpeak(life: NoriLife, messages: TerminalMessage[], now: number) {
  const time = new Date(now)
  const idle = now - life.updated
  if (
    !life.proactive ||
    !life.updated ||
    time.getHours() < 9 ||
    time.getHours() >= 21 ||
    idle < 8 * 60000 ||
    idle > 45 * 60000 ||
    life.lastAttempt >= life.updated ||
    new Date(life.lastAttempt).toDateString() === time.toDateString()
  )
    return false
  const last = messages.at(-1)
  if (last?.sender !== 'construct' || last.personaId !== 'nori') return false
  const input = messages
    .slice(-4)
    .reverse()
    .find((m) => m.sender === 'operator')?.content
  if (
    !input ||
    wantsQuiet.test(input) ||
    /别.*(?:说话|打扰|找我|发消息)|安静|晚安|睡觉|要忙|上课|学习|再见|勿扰|专心|先走|忙着|bye|quiet|leave me|busy|sleep|good night/i.test(
      input,
    )
  )
    return false
  const { mood, scene } = currentLife(life, now)
  return !scene.接触 && mood.想聊天 >= 38 && mood.精力 >= 35 && mood.生气 < 30
}
