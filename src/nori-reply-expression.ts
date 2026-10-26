import { isExpressionName, type ExpressionName } from './live2d/expressions'

/** Recover omitted expression metadata without changing or regenerating a reply. */
export async function resolveNoriReplyExpression(
  reply: { content: string; expression?: ExpressionName },
  signal: AbortSignal,
): Promise<ExpressionName | undefined> {
  signal.throwIfAborted()
  if (isExpressionName(reply.expression)) return reply.expression
  if (!reply.content.trim()) return undefined

  const content = reply.content.length > 12_000
    ? `${reply.content.slice(0, 6_000)}\n${reply.content.slice(-5_999)}`
    : reply.content
  const classificationSignal = AbortSignal.any([signal, AbortSignal.timeout(6_000)])
  try {
    const response = await fetch('/api/nori-expression', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: classificationSignal,
      body: JSON.stringify({ content }),
    })
    signal.throwIfAborted()
    if (classificationSignal.aborted) return undefined
    if (!response.ok) return undefined
    const result: unknown = await response.json()
    signal.throwIfAborted()
    if (classificationSignal.aborted) return undefined
    return typeof result === 'object' && result !== null &&
      'expression' in result && isExpressionName(result.expression)
      ? result.expression
      : undefined
  } catch {
    signal.throwIfAborted()
    return undefined
  }
}
