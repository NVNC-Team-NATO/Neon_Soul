import { isExpressionName, type ExpressionName } from './live2d/expressions'
import { isReplyMotion, type ReplyMotionName } from './live2d/reply-motions'

export interface CompanionReply {
  content: string
  expression?: ExpressionName
  motion?: ReplyMotionName
  affinityDelta: 0 | 1
}

/** Read only the leading control headers; examples in the reply body stay literal. */
export function parseCompanionReply(text: string): CompanionReply {
  let content = text
  let expression: ExpressionName | undefined
  let affinityHeaders = 0
  let positiveAffinity = false
  let motion: ReplyMotionName | undefined
  let motionHeaders = 0

  while (true) {
    // Also consume recognizable broken headers so control syntax never reaches the chat.
    const header = /^\s*(\[\[(expression|affinity|motion)\b[^\r\n]*?(?:\]\]|\]|(?=\r?\n|$)))/i.exec(content)
    if (!header) break
    const value = /^\[\[(?:expression|affinity|motion):([^\]\r\n]*)\]\]$/i.exec(header[1])?.[1]
    if (header[2].toLowerCase() === 'affinity') {
      affinityHeaders += 1
      positiveAffinity = value === '+1'
    } else if (header[2].toLowerCase() === 'motion') {
      motionHeaders += 1
      motion = isReplyMotion(value) ? value : undefined
    } else {
      const candidate = value?.trim()
      if (expression === undefined && isExpressionName(candidate)) expression = candidate
    }
    content = content.slice(header[0].length)
  }

  return {
    content: content.trim(),
    ...(expression === undefined ? {} : { expression }),
    ...(motionHeaders === 1 && motion !== undefined ? { motion } : {}),
    affinityDelta: affinityHeaders === 1 && positiveAffinity ? 1 : 0,
  }
}
