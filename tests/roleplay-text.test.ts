import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { test } from 'node:test'
import { NoriMessage } from '../src/components/NoriMessage.tsx'
import { isNoriConstructMessage, splitNoriNarrative } from '../src/nori-narrative.ts'
import { noriGreeting } from '../src/personas/nori.ts'

function actions(content: string): string[] {
  const segments = splitNoriNarrative(content)
  assert.equal(segments.map(({ text }) => text).join(''), content, 'rendering must preserve every original character')
  return segments.filter(({ kind }) => kind === 'action').map(({ text }) => text)
}

test('distinguishes detailed Chinese and English stage paragraphs from the spoken reply', () => {
  const chinese = '（她微微别过脸，银白色发梢轻晃，伸手将宽大的袖口理平。）'
  const english = '(She tilts her head, brushing a strand of silver hair behind her ear.)'
  const content = `  ${chinese}\n\n我才不是特意来帮你的。\n\n${english}\n\nAll right, let us work through it together.  `
  assert.deepEqual(actions(content), [chinese, english])
  const segments = splitNoriNarrative(content)
  assert.ok(segments.some(({ kind, text }) => kind === 'speech' && text.includes('我才不是')))
  assert.ok(segments.some(({ kind, text }) => kind === 'speech' && text.includes('All right')))
})

test('recognizes the actual initial and reconnect greetings without changing their text', () => {
  for (const score of [0, 33, 70, 100]) {
    const content = noriGreeting(score)
    const directions = actions(content)
    assert.equal(directions.length, score === 0 ? 3 : 1, `greeting at ${score}`)
    assert.ok(directions[0].startsWith('（她'))
    assert.ok(splitNoriNarrative(content).some(({ kind, text }) => kind === 'speech' && text.trim()))
  }
})

test('recognizes a nuanced hug in either language as a physical stage direction', () => {
  for (const direction of [
    '（她轻轻抱住你，稍稍收紧手臂，安静地停留了一会儿。）',
    '（她伸出手，慢慢搂住你的肩，轻拍了两下。）',
    '(She gently hugs you, holding you for a quiet moment.)',
    '(Nori embraces you, her shoulders slowly relaxing.)',
  ]) assert.deepEqual(actions(`${direction}\n\n我在呢。`), [direction])
})

test('keeps ordinary technical parentheses and mathematical notation as plain text', () => {
  const examples = [
    '(a + b) * c = 12',
    '（x，y）表示坐标。',
    '(sin(x) + cos(y))',
    '(Press Enter to continue.)',
    '（点击按钮后，模型会点头。）',
    '(She nods when callback() returns true.)',
    '（她点头解释 x = 1 的计算。）',
    '(Nori is the component name.)',
    '(She nods.) This parenthetical is part of a normal paragraph.',
    '函数（例如 fn(x)）的括号不是动作。',
    'Here is a quoted phrase (she nods) in an ordinary explanation.',
    '\\(She nods\\)',
    '$$\n(She nods)\n$$',
    '\\[\n（她轻轻点头。）\n\\]',
    '    (She nods.)\n\t（她轻轻点头。）',
  ]
  for (const example of examples) assert.deepEqual(actions(example), [], example)
})

test('protects fenced and inline code, including longer fences and unfinished code spans', () => {
  const genuine = '（她轻轻点头，随后将视线移回你这边。）'
  for (const fenced of [
    '```text\n（她轻轻点头。）\n```',
    '~~~text\n(She nods.)\n~~~',
    '````markdown\n```\n（她轻轻点头。）\n```\n````',
    '`（她轻轻点头。）`',
    '``(She nods while holding `code`.)``',
    '`Example:\n（她轻轻点头。）\nend`',
  ]) {
    assert.deepEqual(actions(`${fenced}\n\n${genuine}\n\n继续吧。`), [genuine], fenced)
  }
  for (const unfinished of ['```text\n（她轻轻点头。）', '~~~\n(She nods.)', '`unfinished\n（她轻轻点头。）']) {
    assert.deepEqual(actions(unfinished), [], unfinished)
  }
})

test('preserves CRLF, indentation, blank lines, trailing spaces, and multiline stage prose', () => {
  const direction = '（她微微偏过脸，\r\n指尖悄悄攥紧了袖口。）'
  const content = ` \r\n  ${direction}\r\n\r\n第一段。  \r\n第二行。\t\r\n\r\n`
  assert.deepEqual(actions(content), [direction])
  assert.equal(splitNoriNarrative(content)[0].text, ' \r\n  ')
})

test('incomplete generated parentheses remain visible and become an action only after closing', () => {
  const direction = '（她微微偏过脸，银白色发梢轻晃。）'
  for (let length = 0; length < direction.length; length += 1) {
    assert.deepEqual(actions(direction.slice(0, length)), [], `prefix ${length}`)
  }
  assert.deepEqual(actions(direction), [direction])
  for (const incomplete of ['(She tilts her head', '（她抬眼（轻轻点头）', '（她抬眼)']) {
    assert.deepEqual(actions(incomplete), [], incomplete)
  }
})

test('requires explicit Nori authorship and never styles operators, other personas, or unattributed legacy history', () => {
  assert.equal(isNoriConstructMessage({ sender: 'construct', personaId: 'nori' }), true)
  assert.equal(isNoriConstructMessage({ sender: 'construct', personaId: 'argnori' }), true)
  for (const personaId of ['nori', 'argnori', 'seraphine', 'custom-nori', undefined]) {
    assert.equal(isNoriConstructMessage({ sender: 'operator', personaId }), false)
  }
  for (const personaId of ['nyx-07', 'seraphine', 'custom-nori', undefined]) {
    assert.equal(isNoriConstructMessage({ sender: 'construct', personaId }), false)
  }
})

test('renders stage emphasis using escaped React text nodes instead of interpreting HTML', () => {
  const content = '（她轻轻点头。）\n\n<script>alert("unsafe")</script> & <img src=x onerror=alert(1)>'
  const markup = renderToStaticMarkup(createElement(NoriMessage, { content }))
  assert.match(markup, /<em class="nori-message-action roleplay-action">（她轻轻点头。）<\/em>/)
  assert.match(markup, /&lt;script&gt;/)
  assert.match(markup, /&lt;img src=x onerror=alert\(1\)&gt;/)
  assert.doesNotMatch(markup, /<script|<img/)
  assert.match(markup, /nori-message-speech/)
})
