export const ARGNORI_EXPRESSIONS = [
  { name: '00_Default', zh: '默认', en: 'Default' },
  { name: '01_KiraKira', zh: '星星眼', en: 'Sparkling' },
  { name: '02_Dizzy', zh: '晕乎乎', en: 'Dizzy' },
  { name: '03_Angry', zh: '生气', en: 'Angry' },
  { name: '04_Shy', zh: '害羞', en: 'Shy' },
  { name: '05_Dark', zh: '黑脸', en: 'Dark' },
  { name: '06_Speechless', zh: '无语', en: 'Speechless' },
  { name: '07_Smile', zh: '微笑', en: 'Smile' },
  { name: '08_Tears', zh: '流泪', en: 'Tears' },
  { name: '09_Troubled', zh: '困扰', en: 'Troubled' },
  { name: '10_Doubt', zh: '疑惑', en: 'Doubtful' },
  { name: '11_Disgust', zh: '嫌弃', en: 'Disgusted' },
  { name: '12_Serious', zh: '认真', en: 'Serious' },
  { name: '13_Happy', zh: '开心', en: 'Happy' },
  { name: 'Sleep', zh: '睡觉', en: 'Sleeping' },
  { name: '14_Surprised', zh: '惊讶', en: 'Surprised' },
] as const

export type ExpressionName = typeof ARGNORI_EXPRESSIONS[number]['name']

export function isExpressionName(value: unknown): value is ExpressionName {
  return typeof value === 'string' && ARGNORI_EXPRESSIONS.some(({ name }) => name === value)
}

/** Strip the leading model-control tag before text reaches the conversation. */
export function parseExpressionReply(reply: string): { content: string; expression?: ExpressionName } {
  const tag = /^\s*\[\[expression:([^\]\r\n]*)\]\]\s*/i.exec(reply)
  if (!tag) return { content: reply.trim() }
  const expression = tag[1].trim()
  return {
    content: reply.slice(tag[0].length).trim(),
    ...(isExpressionName(expression) ? { expression } : {}),
  }
}
