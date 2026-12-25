import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  dialogue,
  actions,
  selectExamples,
  variationCue,
} from '../src/personas/nori-dialogue.ts'
import { assess, noriContext } from '../src/personas/nori-state.ts'
import type { TerminalMessage } from '../src/types.ts'

const user = (content: string): TerminalMessage => ({
  id: '1',
  time: '',
  sender: 'operator',
  content,
})
const reply = (content: string): TerminalMessage => ({
  ...user(content),
  sender: 'construct',
  personaId: 'nori',
})
test('sample library contains distinct pairs and scenes, with no control tags', () => {
  const pairs = Object.values(dialogue).flat()
  assert.equal(new Set(pairs).size, 204)
  assert.equal(new Set(Object.values(actions).flat()).size, 50)
  for (const group of Object.values(dialogue)) assert.equal(group.length, 12)
  for (const pair of pairs) assert.match(pair, /^[^|[]+\|[^|[]+$/)
})
test('game context carries through teasing, but not through a change of subject', () => {
  const recent = [user('你输了'), reply('我还没反应过来呢')]
  const follow = selectExamples([...recent, user('笨蛋')], 45)
  assert.match(follow, /上一句/)
  assert.doesNotMatch(follow, /例 /)
  const examples = selectExamples([...recent, user('这局怎么输了')], 45)
  assert.ok(
    dialogue.game.some((row) => examples.includes(row.replace('|', ' → '))),
  )
  assert.equal(examples.split('\n例 ').length, 4)
  assert.doesNotMatch(
    selectExamples([...recent, user('今天好累')], 45),
    /游戏|难度|输|赢|手柄/,
  )
  for (const input of [
    '帮我写游戏代码',
    'hello',
    '翻译这句笨蛋',
    'API 怎么用',
    '数据库报错',
    '这段话讲的是什么',
  ]) {
    assert.equal(selectExamples([...recent, user(input)], 45), '')
  }
})
test('examples respect closeness, exclude identical lines, and only model gestures on request', () => {
  for (const level of [0, 20, 33, 50, 70, 100]) {
    const text = selectExamples([user('想我没')], level)
    assert.doesNotMatch(text, /动作笔法|想我没 →/)
    assert.ok(text.length < 280)
    const start = level >= 70 ? 8 : level >= 33 ? 4 : 0
    assert.ok(
      dialogue.affection
        .slice(start, start + 4)
        .some((row) => text.includes(row.replace('|', ' → '))),
    )
  }
  assert.match(selectExamples([user('抱抱，详细描写')], 80), /动作笔法/)
  assert.doesNotMatch(
    selectExamples([reply('干嘛。'), user('你个笨蛋')], 0),
    /→ 干嘛。/,
  )
})
test('only recent mood affects selection and the prompt has no stale stock example', () => {
  const chat = [
    { ...reply('嗯'), at: 100, expression: '03_Angry' },
    user('笨蛋'),
  ]
  assert.notEqual(noriContext(chat, 30, 200), noriContext(chat, 30, 1500000))
  assert.doesNotMatch(noriContext(chat, 30, 200), /你坐那边吧/)
})

test('a request for quiet is never scored as care or used to start new conversation', () => {
  const chat = [user('今天好累，先别说话了')]
  assert.doesNotMatch(selectExamples(chat, 75), /例 /)
  assert.equal(assess(chat, 42, 'care').next, 42)
})

test('secure affection adapts to closeness, nickname preferences and recent teasing', () => {
  const hug = { ...user('我真的喜欢你呀（抱住）'), id: '0' }
  assert.match(selectExamples([hug], 5), /关系尚浅/)
  assert.match(selectExamples([hug], 45), /问清楚/)
  assert.match(selectExamples([hug], 65), /行动比嘴上坦率/)
  assert.match(selectExamples([hug], 85), /主动撒娇/)
  assert.match(selectExamples([hug], 95), /杂鱼杂鱼/)
  assert.doesNotMatch(selectExamples([reply('杂鱼～'), hug], 100), /杂鱼杂鱼/)
  const stop = user('不要叫我杂鱼')
  assert.doesNotMatch(selectExamples([stop, hug], 100), /杂鱼杂鱼/)
  assert.match(
    selectExamples([stop, reply('好'), user('可以叫我杂鱼了'), hug], 100),
    /杂鱼杂鱼/,
  )
  assert.equal(assess([hug], 95, 'care').next, 95)
})
test('reassurance, consent and follow-up take priority over teasing', () => {
  for (const line of [
    '今天好难过，抱抱我',
    '别抱了',
    '松开手',
    '不喜欢你',
    '别开玩笑了',
  ]) {
    assert.doesNotMatch(selectExamples([user(line)], 100), /杂鱼杂鱼|主动抱紧/)
  }
  assert.match(
    selectExamples(
      [user('我喜欢你'), reply('我知道呀'), user('那我以后不说了')],
      100,
    ),
    /爱听/,
  )
  assert.doesNotMatch(selectExamples([user('我喜欢你的画')], 95), /杂鱼杂鱼/)
})

test('all seven stages give different directions for each gesture', () => {
  for (const input of ['（亲）', '(牵手)', '（摸摸头）', '（抱住）']) {
    const cues = [5, 20, 45, 65, 75, 90, 95].map((score) =>
      selectExamples([user(input)], score),
    )
    assert.equal(new Set(cues).size, 7)
    for (const cue of cues) assert.match(cue, /本轮互动/)
  }
  assert.match(selectExamples([user('（亲）')], 45), /认真还是玩笑/)
  assert.match(selectExamples([user('（牵起你的手）')], 65), /回握/)
  assert.match(selectExamples([user('（摸摸头）')], 75), /力度/)
  assert.match(selectExamples([user('（亲）')], 95), /回亲/)
})

test('a single turn keeps its style across retries and recent teasing overrides nickname selection', () => {
  const chat = { ...user('（抱住）'), id: '0' }
  const samples = Array.from({ length: 16 }, (_, i) =>
    selectExamples([{ ...chat, id: String.fromCharCode(48 + i) }], 100),
  )
  assert.equal(samples.filter((x) => x.includes('杂鱼杂鱼')).length, 4)
  assert.equal(selectExamples([chat], 100), samples[0])
  for (const prior of ['杂鱼杂鱼～', '笨蛋']) {
    assert.doesNotMatch(
      selectExamples([reply(prior), user('嗯'), reply('怎么啦'), chat], 100),
      /杂鱼杂鱼/,
    )
  }
})

test('do not turn refusals, distress or unrelated words into playful contact', () => {
  for (const input of [
    '不要亲我',
    '别再牵我的手',
    '不想被摸头',
    '别再抱了',
    '（抽回手）',
    '今天好难过，抱抱我',
    '亲戚来了',
    '父亲我想你了这句怎么翻译',
    '摸头杀是什么意思',
    '我想亲自做饭',
  ]) {
    assert.doesNotMatch(
      selectExamples([{ ...user(input), id: '0' }], 100),
      /本轮互动|杂鱼杂鱼/,
    )
  }
})

test('recent evasions and repeated stage directions change the next prompt, not the transcript', () => {
  const past = [reply('（翻页。）我也没说不喜欢。'), user('真的？'), reply('（低头。）我也没说过呀。')]
  const cue = variationCue([...past, user('那我坐这儿？')])
  assert.match(variationCue([reply('（过了一会儿，声音很轻。）喜欢。'), user('真的？')]), /只说台词/)
  assert.match(cue, /省去否认/)
  assert.match(cue, /换个开头/)
  assert.match(cue, /只说台词/)
  assert.doesNotMatch(cue, /我也没说/)
  assert.match(noriContext([...past, user('（抱住）详细描写')], 65), /新变化/)
  assert.equal(variationCue([...past, user('翻译这句话')]), '')
  assert.equal(variationCue([user('我也没说不喜欢。'), user('今天呢？')]), '')
  assert.equal(variationCue([{ ...past[0], personaId: 'other' }, user('今天呢？')]), '')
  assert.equal(variationCue([...past, ...Array(4).fill(reply('嗯')), user('今天呢？')]), '')
})
