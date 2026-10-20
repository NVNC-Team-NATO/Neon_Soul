import { isExpressionName, type ExpressionName } from './live2d/expressions'

export interface CompanionReply {
  content: string
  expression?: ExpressionName
  affinityDelta: 0 | 1
}

/** Read only the leading control headers; examples in the reply body stay literal. */
export function parseCompanionReply(text: string): CompanionReply {
  let content = text
  let expression: ExpressionName | undefined
  let affinityHeaders = 0
  let positiveAffinity = false

  while (true) {
    // Also consume recognizable broken headers so control syntax never reaches the chat.
    const header = /^\s*(\[\[(expression|affinity)\b[^\r\n]*?(?:\]\]|\]|(?=\r?\n|$)))/i.exec(content)
    if (!header) break
    const value = /^\[\[(?:expression|affinity):([^\]\r\n]*)\]\]$/i.exec(header[1])?.[1]
    if (header[2].toLowerCase() === 'affinity') {
      affinityHeaders += 1
      positiveAffinity = value === '+1'
    } else {
      const candidate = value?.trim()
      if (expression === undefined && isExpressionName(candidate)) expression = candidate
    }
    content = content.slice(header[0].length)
  }

  return {
    content: content.trim(),
    ...(expression === undefined ? {} : { expression }),
    affinityDelta: affinityHeaders === 1 && positiveAffinity ? 1 : 0,
  }
}
