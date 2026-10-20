import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseCompanionReply } from '../src/conversation-metadata.ts'
import { ARGNORI_EXPRESSIONS, parseExpressionReply } from '../src/live2d/expressions.ts'

test('reads affinity and all 16 expressions in either header order', () => {
  for (const { name } of ARGNORI_EXPRESSIONS) {
    for (const headers of [
      `[[expression:${name}]][[affinity:+1]]`,
      `[[affinity:+1]]\n[[expression:${name}]]`,
    ]) {
      assert.deepEqual(parseCompanionReply(` \n${headers}\n 有意义的回答。 \n`), {
        content: '有意义的回答。', expression: name, affinityDelta: 1,
      })
    }
  }
  assert.deepEqual(parseCompanionReply('[[EXPRESSION:07_Smile]][[AFFINITY:0]]Ready.'), {
    content: 'Ready.', expression: '07_Smile', affinityDelta: 0,
  })
})

test('requires an exact +1 and never infers affinity from ordinary text or an expression', () => {
  for (const reply of ['谢谢，喜欢你。', 'Trust me, +1 affinity.', '', ' \n ']) {
    assert.deepEqual(parseCompanionReply(reply), { content: reply.trim(), affinityDelta: 0 })
  }
  assert.deepEqual(parseCompanionReply('[[expression:13_Happy]]Thanks.'), {
    content: 'Thanks.', expression: '13_Happy', affinityDelta: 0,
  })
  assert.deepEqual(parseCompanionReply('[[affinity:0]]Normal answer.'), {
    content: 'Normal answer.', affinityDelta: 0,
  })
})

test('strips unsupported affinity values and fails closed for negative, excessive, fractional, and malformed values', () => {
  const rejected = [
    '-1', '-100', '+2', '2', '100', '999999999999999999999', '0.5', '+0.5', '+1.0',
    '1', '01', '+01', '+0', '1e0', '+1e0', 'NaN', 'Infinity', '', 'null', 'true',
    ' +1', '+1 ', '\t+1', '+1\t', '+ 1', '＋1', 'ONE', '+1 extra',
  ]
  for (const value of rejected) {
    assert.deepEqual(parseCompanionReply(`[[affinity:${value}]]Useful answer.`), {
      content: 'Useful answer.', affinityDelta: 0,
    }, value)
  }
  for (const header of ['[[affinity=+1]]', '[[affinity:+1]', '[[affinity]]']) {
    assert.deepEqual(parseCompanionReply(`${header}Useful answer.`), {
      content: 'Useful answer.', affinityDelta: 0,
    }, header)
  }
  assert.deepEqual(parseCompanionReply('[[affinity:+1'), { content: '', affinityDelta: 0 })
  assert.deepEqual(parseCompanionReply('[[affinity:+1\nUseful answer.'), {
    content: 'Useful answer.', affinityDelta: 0,
  })
})

test('duplicate affinity headers never grant a point, even across an expression header', () => {
  for (const [first, second] of [['+1', '+1'], ['0', '+1'], ['+1', '0'], ['bad', '+1'], ['+1', '-1']]) {
    assert.deepEqual(parseCompanionReply(`[[affinity:${first}]][[expression:04_Shy]][[affinity:${second}]]Answer.`), {
      content: 'Answer.', expression: '04_Shy', affinityDelta: 0,
    })
  }
  assert.deepEqual(parseCompanionReply('[[affinity=+1]][[affinity:+1]]Answer.'), {
    content: 'Answer.', affinityDelta: 0,
  })
})

test('strips unsupported expression headers without preventing an independent affinity assessment', () => {
  for (const expression of ['unknown', '07_smile', '', '__proto__', 'EXACT_NAME']) {
    assert.deepEqual(parseCompanionReply(`[[expression:${expression}]][[affinity:+1]]Answer.`), {
      content: 'Answer.', affinityDelta: 1,
    })
  }
  assert.deepEqual(parseCompanionReply('[[affinity:+1]][[expression:07_Smile]]'), {
    content: '', expression: '07_Smile', affinityDelta: 1,
  })
})

test('preserves literal metadata examples, code, paragraphs, and unsupported names in the normal body', () => {
  const body = '正文中的 [[affinity:+1]] 和 [[expression:Sleep]] 是示例。\n\n```ts\nconst value = "[[affinity:0]]"\n```'
  assert.deepEqual(parseCompanionReply(body), { content: body, affinityDelta: 0 })
  assert.deepEqual(parseCompanionReply(`[[affinity:+1]][[expression:12_Serious]]${body}`), {
    content: body, expression: '12_Serious', affinityDelta: 1,
  })
  const unknown = '[[affinityExample:+1]][[affinity:+1]] literal text'
  assert.deepEqual(parseCompanionReply(unknown), { content: unknown, affinityDelta: 0 })
})

test('leaves the legacy expression-only parser contract available', () => {
  assert.deepEqual(parseExpressionReply('[[expression:07_Smile]]Hello.'), {
    content: 'Hello.', expression: '07_Smile',
  })
  assert.deepEqual(parseExpressionReply('[[expression:07_Smile] literal text'), {
    content: '[[expression:07_Smile] literal text',
  })
})
