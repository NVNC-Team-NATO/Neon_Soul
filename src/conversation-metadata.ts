import { isBond, type Bond } from './personas/nori-state'
import { isExpressionName, type ExpressionName } from './live2d/expressions'
import { isReplyMotion, type ReplyMotionName } from './live2d/reply-motions'

export interface CompanionReply {
  content: string
  expression?: ExpressionName
  motion?: ReplyMotionName
  affinityDelta: 0 | 1
  bond?: Bond
}

function isEscaped(text: string, index: number): boolean {
  let slashes = 0
  while (index > 0 && text[--index] === '\\') slashes += 1
  return slashes % 2 === 1
}

/** An unfinished code span/fence must not turn its final example into metadata. */
function isCodePosition(text: string, position: number): boolean {
  let fence: { marker: string; length: number } | undefined
  let inlineTicks = 0
  let offset = 0
  for (const line of text.split('\n')) {
    const atPosition = position <= offset + line.length
    const marker = /^ {0,3}(?:(?:[-+*]|\d+[.)])\s+)?(`{3,}|~{3,})(.*)$/.exec(line.replace(/\r$/, ''))
    if (fence) {
      if (atPosition) return true
      if (marker && marker[1][0] === fence.marker && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined
    } else if (!inlineTicks && marker) {
      if (atPosition) return true
      fence = { marker: marker[1][0], length: marker[1].length }
    } else {
      if (atPosition && /^(?: {4}|\t)/.test(line)) return true
      const end = atPosition ? position - offset : line.length
      for (let index = 0; index < end; index += 1) {
        if (line[index] !== '`' || (!inlineTicks && isEscaped(line, index))) continue
        let length = 1
        while (line[index + length] === '`') length += 1
        if (!inlineTicks) inlineTicks = length
        else if (inlineTicks === length) inlineTicks = 0
        index += length - 1
      }
      if (atPosition) return inlineTicks > 0
    }
    offset += line.length + 1
  }
  return false
}

function introducesLiteralTag(text: string): boolean {
  return /(?:\b(?:example|e\.g\.|syntax|format|literal|tag|token|header)(?:\s+(?:is|are|looks? like))?|\b(?:use|write|print|show|emit|contains?|includes?)|(?:例如|比如|示例|例子|标签|格式|字面量|使用|包含|输出)(?:是|为|如下)?)[\s:：=]*$/i.test(text)
}

function isQuotedControl(text: string, position: number): boolean {
  const linePrefix = text.slice(text.lastIndexOf('\n', position - 1) + 1, position)
  const withoutTags = linePrefix.replace(/\[\[[^\r\n]*?\]\]/g, '')
  return /^ {0,3}>/.test(linePrefix) || /^\s*(?:[-+*]|\d+[.)]|#{1,6})\s+$/.test(withoutTags)
}

/** Read control blocks at either reply boundary; prose and code examples stay literal. */
export function parseCompanionReply(text: string): CompanionReply {
  let content = text
  const headers: { kind: string; raw: string }[] = []

  while (true) {
    // Also consume recognizable broken headers so control syntax never reaches the chat.
    const header = /^\s*(\[\[(expression|affinity|motion|bond)\b[^\r\n]*?(?:\]\]|\]|(?=\r?\n|$)))/i.exec(content)
    if (!header || isCodePosition(content, header[0].indexOf('[['))) break
    headers.push({ kind: header[2].toLowerCase(), raw: header[1] })
    content = content.slice(header[0].length)
  }

  let body = content
  const footers: typeof headers = []
  while (true) {
    const footer = /\[\[(expression|affinity|motion|bond)\b[^[\]\r\n]*(?:\]\]|\])?\s*$/i.exec(body)
    if (!footer || isEscaped(body, footer.index) || isCodePosition(body, footer.index) || isQuotedControl(body, footer.index)) break
    footers.unshift({ kind: footer[1].toLowerCase(), raw: footer[0].trimEnd() })
    body = body.slice(0, footer.index).trimEnd()
  }
  if (footers.length && !introducesLiteralTag(body)) {
    headers.push(...footers)
    content = body
  }

  let expression: ExpressionName | undefined
  let bond: Bond | undefined
  let affinityHeaders = 0
  let positiveAffinity = false
  let motion: ReplyMotionName | undefined
  let motionHeaders = 0

  for (const header of headers) {
    const value = (header.kind === 'expression'
      ? /^\[\[expression[ \t]*[:：]([^\]\r\n]*)\]\]$/i
      : /^\[\[(?:affinity|motion|bond)[:：]([^\]\r\n]*)\]\]$/i).exec(header.raw)?.[1]
    if (header.kind === 'bond') {
      if (isBond(value)) bond = value
    } else if (header.kind === 'affinity') {
      affinityHeaders += 1
      // Normalize only fullwidth numeric punctuation; unsupported values still fail closed.
      const normalized = value?.replace(/[０-９＋]/g, (char) => char === '＋' ? '+' : String(char.charCodeAt(0) - 0xff10))
      positiveAffinity = normalized === '+1'
    } else if (header.kind === 'motion') {
      motionHeaders += 1
      motion = isReplyMotion(value) ? value : undefined
    } else {
      const candidate = value?.trim()
      if (expression === undefined && isExpressionName(candidate)) expression = candidate
    }
  }

  return {
    content: content.trim(),
    ...(bond && headers.filter(h => h.kind === 'bond').length === 1 ? { bond } : {}),
    ...(expression === undefined ? {} : { expression }),
    ...(motionHeaders === 1 && motion !== undefined ? { motion } : {}),
    affinityDelta: affinityHeaders === 1 && positiveAffinity ? 1 : 0,
  }
}
