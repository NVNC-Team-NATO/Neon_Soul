import type { TerminalMessage } from './types'

export interface NarrativeSegment {
  kind: 'speech' | 'action'
  text: string
}

interface ProtectedRange { start: number; end: number }

/** Legacy messages without an author remain plain instead of guessing their persona. */
export function isNoriConstructMessage(message: Pick<TerminalMessage, 'sender' | 'personaId'>): boolean {
  return message.sender === 'construct' && (message.personaId === 'nori' || message.personaId === 'argnori')
}

function escaped(text: string, position: number): boolean {
  let backslashes = 0
  while (position > 0 && text[--position] === '\\') backslashes += 1
  return backslashes % 2 === 1
}

function delimiterEnd(text: string, marker: string, from: number, exactRun = false): number {
  let position = text.indexOf(marker, from)
  while (position !== -1) {
    if (!escaped(text, position) && (!exactRun || (
      text[position - 1] !== marker[0] && text[position + marker.length] !== marker[0]
    ))) return position + marker.length
    position = text.indexOf(marker, position + marker.length)
  }
  return -1
}

/** Protect Markdown code and math before looking for narrative parentheses. */
function protectedRanges(text: string): ProtectedRange[] {
  const blocks: ProtectedRange[] = []
  let fence: { character: string; length: number; start: number } | undefined
  for (const line of text.matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/g)) {
    if (!line[0]) continue
    const marker = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/.exec(line[0])
    if (fence) {
      if (marker && marker[1][0] === fence.character && marker[1].length >= fence.length && !marker[2].trim()) {
        blocks.push({ start: fence.start, end: line.index + line[0].length })
        fence = undefined
      }
    } else if (marker) {
      fence = { character: marker[1][0], length: marker[1].length, start: line.index }
    } else if (/^(?: {4}|\t)/.test(line[0])) {
      blocks.push({ start: line.index, end: line.index + line[0].length })
    }
  }
  if (fence) blocks.push({ start: fence.start, end: text.length })

  const inline: ProtectedRange[] = []
  let blockIndex = 0
  for (let position = 0; position < text.length;) {
    while (blocks[blockIndex]?.end <= position) blockIndex += 1
    const block = blocks[blockIndex]
    if (block && position >= block.start) { position = block.end; continue }
    if (escaped(text, position)) { position += 1; continue }

    let marker: string | undefined
    let closing: string | undefined
    if (text[position] === '`') {
      let end = position + 1
      while (text[end] === '`') end += 1
      marker = text.slice(position, end)
      closing = marker
    } else if (text[position] === '$') {
      marker = text[position + 1] === '$' ? '$$' : '$'
      closing = marker
    } else if (text.startsWith('\\(', position) || text.startsWith('\\[', position)) {
      marker = text.slice(position, position + 2)
      closing = marker === '\\(' ? '\\)' : '\\]'
    }
    if (!marker || !closing) { position += 1; continue }
    let end = delimiterEnd(text, closing, position + marker.length, marker[0] === '`' || marker[0] === '$')
    // A partially generated code span or LaTeX block must remain literal until it closes.
    if (end < 0 && marker !== '$' && marker !== '$$') end = text.length
    if (end < 0) { position += marker.length; continue }
    inline.push({ start: position, end })
    position = end
  }
  return [...blocks, ...inline].sort((left, right) => left.start - right.start)
}

function parenthesisEnd(text: string, start: number): number {
  const closing = [text[start] === '（' ? '）' : ')']
  for (let position = start + 1; position < text.length; position += 1) {
    if (escaped(text, position)) continue
    const character = text[position]
    if (character === '(' || character === '（') closing.push(character === '（' ? '）' : ')')
    else if (character === ')' || character === '）') {
      if (character !== closing.pop()) return -1
      if (closing.length === 0) return position + 1
    }
  }
  return -1
}

function describesAction(body: string): boolean {
  // Even a sentence mentioning a gesture remains code/math when it contains its syntax.
  if (/[`{}<>=$+*/^]|=>|\\[()[\]]|\b(?:const|let|var|function|return|import|export|console|JSON|SQL|sin|cos|sqrt)\b|[a-z_$][\w.$]*\s*\(/i.test(body)) return false
  const chineseSubject = /^(?:她|Nori|我(?!们)|轻轻|微微|缓缓|悄悄|慢慢|稍稍|小心|不自觉|别过|偏过|歪头|移开|抬|垂眸|眨|眯|抿|咬唇|轻哼|轻笑|点头|摇头|伸手|收回手|抱臂|抱住|拥抱|搂|握|牵|揉|摸|攥|俯身|侧身|叹气|皱眉|扬眉|撇嘴|(?:银白色?|白色|纤细的?|微凉的?)?(?:发梢|发丝|手指|指尖|眼睫|耳尖|肩膀))/i
  const chineseGesture = /别过|偏过|歪头|移开视线|抬(?:起)?头|抬眼|垂眸|眨(?:了眨)?眼|眯(?:起|了眯)?眼|抿(?:了抿)?唇|咬唇|轻哼|哼了|轻笑|笑意|点(?:了点)?头|摇(?:了摇)?头|伸(?:出)?手|抬(?:起)?手|收回手|轻敲|靠近|贴近|后退|抱臂|抱住|拥抱|搂(?:住|紧)|张开手臂|环住|握住|握紧|牵(?:住|起)|揉(?:了揉)?|摸(?:了摸)?|攥|捏|拽|轻拍|俯(?:下)?身|侧身|挪|撩|拢|理平|叹气|皱眉|扬眉|撇嘴|(?:耳尖|脸颊)[^。]{0,8}(?:红|烫)|(?:发梢|发丝)[^。]{0,8}(?:晃|拂|扫|垂)/
  const englishSubject = /^(?:she|Nori|I|gently|slightly|quietly|softly|slowly|shyly|with\b|nods?\b|smil(?:es?|ing)\b|tilts?\b|glances?\b|blush(?:es|ing)?\b|sighs?\b|hugs?\b|embraces?\b)/i
  const englishGesture = /\b(?:nod(?:s|ded|ding)?|smil(?:e[sd]?|ing)|glanc(?:e[sd]?|ing)|tilt(?:s|ed|ing)?|tuck(?:s|ed|ing)?|brush(?:es|ed|ing)?|reach(?:es|ed|ing)?|blink(?:s|ed|ing)?|blush(?:es|ed|ing)?|sigh(?:s|ed|ing)?|pout(?:s|ed|ing)?|fidget(?:s|ed|ing)?|shrug(?:s|ged|ging)?|lean(?:s|ed|ing)?|lower(?:s|ed|ing)?|rais(?:e[sd]?|ing)|whisper(?:s|ed|ing)?|murmur(?:s|ed|ing)?|huff(?:s|ed|ing)?|clasp(?:s|ed|ing)?|touch(?:es|ed|ing)?|laugh(?:s|ed|ing)?|hug(?:s|ged|ging)?|embrac(?:e[sd]?|ing)|cuddl(?:e[sd]?|ing))\b/i
  return (chineseSubject.test(body) && chineseGesture.test(body)) || (englishSubject.test(body) && englishGesture.test(body))
}

/** A lossless view over standalone stage paragraphs, never a content rewrite. */
export function splitNoriNarrative(text: string): NarrativeSegment[] {
  const protectedSpans = protectedRanges(text)
  const segments: NarrativeSegment[] = []
  let speechStart = 0
  let protectedIndex = 0
  for (let position = 0; position < text.length;) {
    while (protectedSpans[protectedIndex]?.end <= position) protectedIndex += 1
    const protectedSpan = protectedSpans[protectedIndex]
    if (protectedSpan && position >= protectedSpan.start) { position = protectedSpan.end; continue }
    if ((text[position] !== '(' && text[position] !== '（') || escaped(text, position)) { position += 1; continue }

    const lineStart = Math.max(text.lastIndexOf('\n', position - 1), text.lastIndexOf('\r', position - 1)) + 1
    if (!/^ {0,3}$/.test(text.slice(lineStart, position))) { position += 1; continue }
    const end = parenthesisEnd(text, position)
    const following = end < 0 ? '' : text.slice(end).split(/[\r\n]/, 1)[0]
    if (end < 0 || following.trim() || protectedSpans.some((span) => span.start < end && span.end > position) ||
      !describesAction(text.slice(position + 1, end - 1).trim())) {
      position += 1
      continue
    }
    if (position > speechStart) segments.push({ kind: 'speech', text: text.slice(speechStart, position) })
    segments.push({ kind: 'action', text: text.slice(position, end) })
    speechStart = end
    position = end
  }
  if (speechStart < text.length) segments.push({ kind: 'speech', text: text.slice(speechStart) })
  return segments
}
