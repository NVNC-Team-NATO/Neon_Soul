import { currentLife, type NoriLife } from './nori-life'
import { wantsQuiet } from './nori-dialogue'
import type { TerminalMessage } from '../types'

// Respect a request for one line without exposing text the model chose not to share.
export function diaryExcerpt(input: string, page: string | undefined, reply: string) {
  if (!page || !/一句|一小段|one (?:line|sentence|passage)/i.test(input) ||
    /解释|为什么|感想|讲讲|说说|explain|why|comment/i.test(input)) return reply
  const body = page.replace(/\r\n?/g, '\n')
  for (const match of reply.matchAll(/“([^”]+)”|「([^」]+)」|"([^"]+)"/g)) {
    const quote = (match[1] ?? match[2] ?? match[3]).trim().replace(/\r\n?/g, '\n')
    if (quote && body.includes(quote)) return reply.slice(0, match.index + match[0].length)
  }
  return reply
}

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
