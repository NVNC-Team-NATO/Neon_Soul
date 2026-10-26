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

test('expression headers tolerate horizontal spacing before either colon without relaxing affinity values', () => {
  for (const tag of ['[[expression :03_Angry]]', '[[expression\t： 07_Smile ]]']) {
    const expression = tag.includes('03_Angry') ? '03_Angry' : '07_Smile'
    for (const reply of [`${tag}\r\nAnswer.`, `Answer.\r\n${tag}`]) {
      assert.deepEqual(parseCompanionReply(reply), { content: 'Answer.', expression, affinityDelta: 0 })
    }
  }
  assert.deepEqual(parseCompanionReply('[[affinity :+1]][[expression :03_Angry]]Answer.'), {
    content: 'Answer.', expression: '03_Angry', affinityDelta: 0,
  })
})

test('strips unsupported affinity values and fails closed for negative, excessive, fractional, and malformed values', () => {
  const rejected = [
    '-1', '-100', '+2', '2', '100', '999999999999999999999', '0.5', '+0.5', '+1.0',
    '1', '01', '+01', '+0', '1e0', '+1e0', 'NaN', 'Infinity', '', 'null', 'true',
    ' +1', '+1 ', '\t+1', '+1\t', '+ 1', 'ONE', '+1 extra',
  ]
  for (const value of rejected) {
    assert.deepEqual(parseCompanionReply(`[[affinity:${value}]]Useful answer.`), {
      content: 'Useful answer.', affinityDelta: 0,
    }, value)
    assert.deepEqual(parseCompanionReply(`Useful answer.[[affinity:${value}]]`), {
      content: 'Useful answer.', affinityDelta: 0,
    }, `trailing ${value}`)
  }
  for (const header of ['[[affinity=+1]]', '[[affinity:+1]', '[[affinity]]']) {
    assert.deepEqual(parseCompanionReply(`${header}Useful answer.`), {
      content: 'Useful answer.', affinityDelta: 0,
    }, header)
    assert.deepEqual(parseCompanionReply(`Useful answer.${header}`), {
      content: 'Useful answer.', affinityDelta: 0,
    }, `trailing ${header}`)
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

test('accepts each native reaction in every order with expression and affinity headers', () => {
  const motions = ['nod', 'shake', 'excited', 'angry', 'troubled', 'dizzy']
  for (const motion of motions) {
    const motionTag = `[[motion:${motion}]]`
    const expression = '[[expression:07_Smile]]'
    const affinity = '[[affinity:+1]]'
    for (const headers of [
      [motionTag, expression, affinity], [motionTag, affinity, expression],
      [expression, motionTag, affinity], [expression, affinity, motionTag],
      [affinity, motionTag, expression], [affinity, expression, motionTag],
    ]) {
      assert.deepEqual(parseCompanionReply(` \n${headers.join('\n')}\n（她轻轻点头，银白的发梢晃了晃。）\n\n继续吧。`), {
        motion, expression: '07_Smile', affinityDelta: 1,
        content: '（她轻轻点头，银白的发梢晃了晃。）\n\n继续吧。',
      }, `${motion}: ${headers.join('')}`)
    }
  }
  assert.deepEqual(parseCompanionReply('[[MOTION:nod]]明白了。'), {
    motion: 'nod', content: '明白了。', affinityDelta: 0,
  })
})

test('invalid native reactions never activate a gesture but keep independent valid metadata and prose', () => {
  for (const motion of ['hug', 'walk', 'tilt', 'lean', 'Nod', 'SHAKE', '', ' nod', 'nod ', '__proto__', 'constructor', 'nod,shake']) {
    assert.deepEqual(parseCompanionReply(`[[motion:${motion}]][[expression:04_Shy]][[affinity:+1]]（她犹豫片刻，缓缓靠近。）\n\n我听着呢。`), {
      content: '（她犹豫片刻，缓缓靠近。）\n\n我听着呢。', expression: '04_Shy', affinityDelta: 1,
    }, motion)
  }
})

test('duplicate or malformed motion headers fail closed without duplicating reactions', () => {
  for (const [first, second] of [['nod', 'nod'], ['nod', 'shake'], ['hug', 'nod'], ['nod', 'hug']]) {
    assert.deepEqual(parseCompanionReply(`[[motion:${first}]][[affinity:0]][[motion:${second}]]回答保留。`), {
      content: '回答保留。', affinityDelta: 0,
    })
  }
  for (const header of ['[[motion=nod]]', '[[motion:nod]', '[[motion]]']) {
    assert.deepEqual(parseCompanionReply(`${header}回答保留。`), { content: '回答保留。', affinityDelta: 0 }, header)
    assert.deepEqual(parseCompanionReply(`${header}[[motion:nod]]回答保留。`), { content: '回答保留。', affinityDelta: 0 }, header)
  }
  assert.deepEqual(parseCompanionReply('[[motion:nod'), { content: '', affinityDelta: 0 })
  assert.deepEqual(parseCompanionReply('[[motion:nod\n回答保留。'), { content: '回答保留。', affinityDelta: 0 })
})

test('motion examples inside normal prose or code stay literal and cannot trigger an animation', () => {
  const body = '说明：[[motion:nod]] 是控制标签示例。\n\n```text\n[[motion:shake]]\n```\n\n（她理了理袖口，继续解释。）'
  assert.deepEqual(parseCompanionReply(body), { content: body, affinityDelta: 0 })
  assert.deepEqual(parseCompanionReply(`[[affinity:0]][[expression:12_Serious]]${body}`), {
    content: body, expression: '12_Serious', affinityDelta: 0,
  })
  assert.deepEqual(parseCompanionReply('[[motionExample:nod]][[motion:nod]] literal text'), {
    content: '[[motionExample:nod]][[motion:nod]] literal text', affinityDelta: 0,
  })
})

test('a final affinity footer is stripped from the visible answer, both adjacent to prose and on its own line', () => {
  const body = '（她微微别过脸，银白色的发梢轻晃。）\n\n哼，这次就陪你把它做好。'
  for (const separator of ['', ' ', '\n', '\n\n']) {
    assert.deepEqual(parseCompanionReply(`${body}${separator}[[affinity:+1]] \n`), {
      content: body, affinityDelta: 1,
    })
  }
  assert.deepEqual(parseCompanionReply('Useful answer [[affinity:+1]]'), { content: 'Useful answer', affinityDelta: 1 })
})

test('leading and trailing metadata blocks share validation and preserve their natural ordering', () => {
  for (const { name } of ARGNORI_EXPRESSIONS) {
    for (const reply of [
      `Answer.[[expression:${name}]][[affinity:+1]][[motion:nod]]`,
      `Answer.\n[[motion:nod]]\n[[affinity:+1]]\n[[expression:${name}]]`,
      `[[expression:${name}]]Answer.[[affinity:+1]][[motion:nod]]`,
      `[[affinity:+1]][[motion:nod]]Answer.[[expression:${name}]]`,
    ]) {
      assert.deepEqual(parseCompanionReply(reply), { content: 'Answer.', expression: name, motion: 'nod', affinityDelta: 1 })
    }
  }
  assert.deepEqual(parseCompanionReply('[[expression:04_Shy]]Answer.[[expression:07_Smile]]'), {
    content: 'Answer.', expression: '04_Shy', affinityDelta: 0,
  })
  for (const expression of ['unknown', '07_smile', '__proto__']) {
    assert.deepEqual(parseCompanionReply(`Answer.[[expression:${expression}]][[affinity:+1]]`), { content: 'Answer.', affinityDelta: 1 })
  }
  for (const motion of ['hug', 'Nod', '__proto__', ' nod']) {
    assert.deepEqual(parseCompanionReply(`Answer.[[motion:${motion}]][[affinity:+1]]`), { content: 'Answer.', affinityDelta: 1 })
  }
})

test('duplicate and conflicting affinity or motion tags fail closed across both reply boundaries', () => {
  for (const [first, second] of [['+1', '+1'], ['0', '+1'], ['+1', '0'], ['bad', '+1'], ['+1', '-1']]) {
    for (const reply of [
      `[[affinity:${first}]]Answer.[[affinity:${second}]]`,
      `Answer.[[affinity:${first}]][[expression:07_Smile]][[affinity:${second}]]`,
    ]) {
      const parsed = parseCompanionReply(reply)
      assert.equal(parsed.content, 'Answer.')
      assert.equal(parsed.affinityDelta, 0)
    }
  }
  assert.deepEqual(parseCompanionReply('[[affinity=+1]]Answer.[[affinity:+1]]'), { content: 'Answer.', affinityDelta: 0 })
  assert.deepEqual(parseCompanionReply('[[motion:nod]]Answer.[[motion:shake]][[affinity:+1]]'), { content: 'Answer.', affinityDelta: 1 })
  assert.deepEqual(parseCompanionReply('Answer.[[motion:nod]][[motion:nod]]'), { content: 'Answer.', affinityDelta: 0 })
})

test('Chinese numeric typography is normalized only for the same zero-or-one metadata contract', () => {
  for (const tag of ['[[affinity：+1]]', '[[affinity:+１]]', '[[affinity：＋１]]', '[[AFFINITY:＋1]]']) {
    assert.deepEqual(parseCompanionReply(`${tag}Answer.`), { content: 'Answer.', affinityDelta: 1 }, tag)
    assert.deepEqual(parseCompanionReply(`Answer.${tag}`), { content: 'Answer.', affinityDelta: 1 }, tag)
  }
  assert.deepEqual(parseCompanionReply('Answer.[[affinity：０]]'), { content: 'Answer.', affinityDelta: 0 })
  for (const value of ['＋２', '－１', '＋１.０', '＋０１', ' ＋１', '＋１ ', '１']) {
    assert.deepEqual(parseCompanionReply(`Answer.[[affinity：${value}]]`), { content: 'Answer.', affinityDelta: 0 }, value)
  }
  assert.deepEqual(parseCompanionReply('[[affinity:+1]]Answer.[[affinity：＋１]]'), { content: 'Answer.', affinityDelta: 0 })
})

test('footer examples in Markdown code, escaped literals, and explicit prose examples remain visible and inert', () => {
  const examples = [
    'Use `[[affinity:+1]]`',
    'An unfinished inline example: `[[affinity:+1]]',
    'A multiline inline example: ``start\n[[affinity:+1]]',
    '```text\n[[affinity:+1]]\n```',
    '```text\n[[affinity:+1]]',
    '~~~text\n[[expression:Sleep]][[affinity:+1]]',
    '- ~~~text\n  [[affinity:+1]]',
    '1. ~~~text\n   [[affinity:+1]]',
    '    [[affinity:+1]]',
    '\t[[affinity:+1]]',
    '\\[[affinity:+1]]',
    'For example: [[affinity:+1]]',
    'The tag is [[affinity:+1]]',
    'The format is [[affinity:+1]]',
    'Example of the format: [[affinity:+1]]',
    'Supported control values include [[affinity:+1]]',
    'Example:\n[[expression:Sleep]][[affinity:+1]]',
    '> [[affinity:+1]]',
    '> Quoted text [[affinity:+1]]',
    '- [[affinity:+1]]',
    '- [[expression:Sleep]][[affinity:+1]]',
    '1. [[affinity:+1]]',
    '### [[affinity:+1]]',
    '例如：[[affinity:+1]]',
    '控制标签如下：[[affinity:+1]]',
    '请使用 [[affinity:+1]]',
  ]
  for (const body of examples) {
    assert.deepEqual(parseCompanionReply(body), { content: body.trim(), affinityDelta: 0 }, body)
    assert.deepEqual(parseCompanionReply(`[[affinity:0]]\n${body}`), { content: body.trim(), affinityDelta: 0 }, `prefixed ${body}`)
  }
  const codeThenReply = '```text\n[[affinity:+1]]\n```\n\nThat is the literal syntax.'
  assert.deepEqual(parseCompanionReply(`${codeThenReply}\n[[affinity:0]]`), { content: codeThenReply, affinityDelta: 0 })
  const escapedCodeEnding = '`foo\\` bar'
  assert.deepEqual(parseCompanionReply(`${escapedCodeEnding} [[affinity:+1]]`), { content: escapedCodeEnding, affinityDelta: 1 })
})

test('unfinished footer controls are hidden but never grant affinity or activate motion', () => {
  for (const footer of ['[[affinity:+1', '[[affinity:+1]', '[[motion:nod', '[[motion:nod]']) {
    assert.deepEqual(parseCompanionReply(`A partial answer.${footer}`), { content: 'A partial answer.', affinityDelta: 0 }, footer)
  }
})
