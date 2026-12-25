import { idleNotes, noriHistory } from '../src/personas/nori-history.ts'
import { diaryExcerpt } from '../src/personas/nori-pacing.ts'
import assert from 'node:assert/strict'
import { test, afterEach } from 'node:test'
import {
  afterReply,
  restoreLife,
  currentLife,
  lifeContext,
  recalled,
} from '../src/personas/nori-life.ts'
import { canSpeak, dialogueParts } from '../src/personas/nori-pacing.ts'
import { usePersonaStore as store } from '../src/store/usePersonaStore.ts'

const noon = new Date(2026, 5, 4, 12).getTime()
const minute = 60000
afterEach(() => store.setState(store.getInitialState(), true))
const step = (input: string, reply = '嗯。', life = restoreLife()) =>
  afterReply(life, input, reply, 'ordinary', undefined, 'id', noon)

test('empty by default, explicit corrections replace stale notes, unrelated input stays quiet', () => {
  assert.deepEqual(restoreLife().memories, [])
  let life = step('记住我的昵称是青柠，我喜欢冰茶')
  life = step('记住我的昵称现在是小柚，我不喜欢冰茶了', '嗯。', life)
  assert.equal(life.memories.length, 2)
  assert.match(lifeContext(life, '我的昵称是什么', noon), /小柚/)
  assert.doesNotMatch(lifeContext(life, '我的昵称是什么', noon), /青柠|冰茶/)
  assert.match(lifeContext(life, '我喜欢什么', noon), /不喜欢冰茶/)
  assert.doesNotMatch(lifeContext(life, '今天好热', noon), /青柠|小柚|冰茶/)
  assert.deepEqual(restoreLife(JSON.parse(JSON.stringify(life))), life)
  assert.deepEqual(restoreLife().memories, [])
})
test('skip secrets, questions and hypothetical facts, keep source dates and five categories', () => {
  for (const text of [
    '我的昵称是青柠',
    '如果我喜欢猫',
    '我喜欢你',
    '我的昵称是什么？',
    '我的密码是abc',
    '不要记我喜欢茶',
    '我喜欢什么',
    '记得我喜欢喝什么吗',
  ])
    assert.deepEqual(step(text).memories, [])
  const life = afterReply(
    restoreLife(),
    '记住我的昵称是青柠，我喜欢冰茶，我今天很开心，我明天有比赛',
    '好',
    'shared',
    undefined,
    'example',
    noon,
  )
  assert.deepEqual(
    life.memories.map((m) => m.kind),
    ['事实', '偏好', '心情', '约定', '共同经历'],
  )
  assert.equal(recalled(life.memories, '明天比赛', noon)[0].source, 'example')
  assert.ok(life.memories.every((m) => m.at === noon))
  assert.equal(restoreLife({ ...life, memories: [null] as never }).memories.length, 0)
})
test('only accepted contact persists, requests for space and long pauses stop it', () => {
  assert.equal(step('（抱住）', '（退后一步）').scene.接触, '')
  const life = step('（抱住）', '（坐在窗边，放下手里的漫画，回抱住你）')
  assert.equal(life.scene.姿势, '坐着')
  assert.equal(life.scene.位置, '窗边')
  assert.equal(life.scene.手中, '')
  const next = step('嗯', '（没有松开）', life)
  assert.match(lifeContext(next, '等一下', noon + minute), /拥抱/)
  assert.equal(currentLife(next, noon + 25 * minute).scene.接触, '')
  assert.equal(step('别放开', '（没松手）', life).scene.接触, '拥抱')
  assert.equal(step('放开', '（抱住你）', life).scene.接触, '')
  assert.equal(step('（松开手）', '好', life).scene.接触, '')
  assert.equal(step('（伸手）', '（握住你的手）').scene.接触, '牵手')
})
test('mood fades separately from trust and familiarity', () => {
  const life = afterReply(restoreLife(), '我修好了', '太好了', 'promise', '04_Shy', 'first', noon)
  assert.ok(life.relation.信任 > life.relation.熟悉)
  assert.ok(currentLife(life, noon + 120 * minute).mood.害羞 < life.mood.害羞)
  assert.equal(
    afterReply(life, '晚安', '晚安', 'ordinary', undefined, 'next', noon + 120 * minute).relation.信任,
    life.relation.信任,
  )
})
test('only completed Nori turns update the vault and other personas cannot access or erase it', () => {
  const s = store.getState
  s().addMessage('operator', '我喜欢冰茶')
  assert.equal(s().noriLife.memories.length, 0)
  s().completeReply('nori', 'one', '嗯', '04_Shy', 'ordinary')
  const life = s().noriLife
  assert.equal(life.memories.length, 1)
  s().completeReply('nori', 'one', '另一条', '03_Angry', 'hurt')
  assert.equal(s().noriLife, life)
  s().syncPersona('nyx-07')
  s().addMessage('operator', '我喜欢什么')
  assert.doesNotMatch(s().buildSystemPrompt(), /冰茶|生活连续性/)
  s().clearMemory('current')
  assert.equal(s().noriLife, life)
  s().syncPersona('nori')
  s().clearMemory('current')
  assert.deepEqual(s().noriLife, restoreLife())
})
test('idle activity requires opt-in, daytime, a recent conversation and no quiet request', () => {
  const s = store.getState()
  s.addMessage('operator', '猜猜我画的是什么')
  s.completeReply('nori', 't', '猫', '13_Happy', 'ordinary')
  const { messages, noriLife } = store.getState()
  const life = { ...noriLife, updated: noon, proactive: true }
  const now = noon + 9 * minute
  assert.equal(canSpeak(life, messages, now), true)
  for (const at of [noon, noon + 46 * minute, noon + 10 * 60 * minute])
    assert.equal(canSpeak(life, messages, at), false)
  assert.equal(canSpeak({ ...life, lastAttempt: noon - minute }, messages, now), false)
  assert.equal(canSpeak({ ...life, proactive: false }, messages, now), false)
  messages.forEach((m, i) => {
    if (m.sender === 'operator')
      assert.equal(
        canSpeak(
          life,
          messages.map((v, n) => (i === n ? { ...v, content: '想静一静' } : v)),
          now,
        ),
        false,
      )
  })
})
test('separate brief dialogue only, leave code, explanations and actions intact', () => {
  assert.deepEqual(dialogueParts('猜错了。\n\n再给你一次机会。'), ['猜错了。', '再给你一次机会。'])
  for (const text of [
    '（坐下）\n\n嗯。',
    '一句话\n\n还没完',
    '1. 操作。\n\n2. 运行。',
    'hello().\n\nworld',
  ])
    assert.deepEqual(dialogueParts(text), [text])
})

test('legacy vaults start without personal notes, live updates restore only the incoming vault', () => {
  const state = store.getState()
  const legacy = {
    personas: state.personas,
    currentPersonaId: 'nori',
    systemLogs: [],
    affinities: { nori: 73 },
    affinityVersion: 1 as const,
    messages: state.messages,
  }
  const life = step('我喜欢抹茶')
  state.replacePersistedState(legacy)
  assert.equal(store.getState().noriLife.relation.熟悉, 73)
  assert.deepEqual(store.getState().noriLife.memories, [])
  state.applyLiveState({ ...legacy, noriLife: life })
  assert.equal(store.getState().noriLife.memories[0].text, '我喜欢抹茶')
  state.replacePersistedState(legacy)
  assert.deepEqual(store.getState().noriLife.memories, [])
})

test('a single requested diary quote ends at the verified text, keeping refusals and ordinary replies intact', () => {
  const text = '柚子今天在窗外打了三个圈。'
  const lead = '[[expression:04_Shy]][[bond:ordinary]]……就一句啊。“' + text + '”'
  const reply = lead + ' 柚子是条橙白色的鱼。'
  const input = '原封不动地读一句给我听吗？'
  assert.equal(diaryExcerpt(input, text, reply), lead)
  assert.equal(diaryExcerpt(input, text, '「' + text + '」多余'), '「' + text + '」')
  assert.equal(diaryExcerpt(input, undefined, reply), reply)
  assert.equal(diaryExcerpt(input, '另一段原文', reply), reply)
  assert.equal(diaryExcerpt('念一句，讲讲感想。', text, reply), reply)
  assert.equal(diaryExcerpt(input, text, '这篇想自己留着。'), '这篇想自己留着。')
})

test('pinned notes survive eviction, correction and reload without consuming the eight ranked slots', () => {
  const life = step('记住我的昵称是青柠')
  const pin = { ...life.memories[0], pinned: true }
  life.memories = [pin, ...Array.from({ length: 500 }, (_, i) => ({
    ...pin, pinned: false, id: String(i), key: String(i), text: '漫画' + i,
  }))]
  const full = step('我喜欢冰茶', '好', life)
  assert.equal(full.memories.length, 501)
  assert.equal(full.memories[0].id, pin.id)
  const corrected = restoreLife(step('记住我的昵称现在是小柚', '嗯', full))
  const notes = recalled(corrected.memories, '漫画', noon)
  assert.equal(notes.length, 9)
  assert.equal(notes[0].id, pin.id)
  assert.match(notes[0].text, /小柚/)
  assert.equal(notes[0].pinned, true)
})

test('shared names, English preferences and projects are searchable and idle recall requires opt-in', () => {
  let life = step('我们给窗外的小鱼取名叫泡泡')
  life = step('小鱼改名叫柚子', '嗯', life)
  assert.equal(life.memories.length, 1)
  life = step('I like green tea', '嗯', life)
  life = step("I'm building SyntaxSenpai", '嗯', life)
  assert.match(lifeContext(life, 'what about SyntaxSenpai', noon), /SyntaxSenpai/)
  assert.match(lifeContext(life, 'what tea do I drink', noon), /green tea/)
  const chat = [{ sender: 'operator' as const, content: '那条小鱼叫什么', personaId: 'nori', time: '', id: 'q' }]
  assert.deepEqual(idleNotes({ ...life, proactive: true }, chat, noon), [])
  assert.deepEqual(idleNotes({ ...life, proactive: true, idleRecall: true }, chat, noon), ['小鱼改名叫柚子'])
})

test('older extracts are bounded, scoped to Nori and exclude sensitive or unfinished exchanges', () => {
  const ask = { sender: 'operator' as const, content: '给小鱼取名叫泡泡', personaId: 'nori', time: '', id: 'q' }
  const reply = { ...ask, sender: 'construct' as const, content: '泡泡，过来。', turnId: 'a', at: noon }
  const recent = Array(200).fill({ ...ask, content: '嗯' })
  const past = [ask, reply, { ...ask, content: '小鱼密码' }, reply, ask, { ...reply, turnId: undefined, content: '未完成' }]
  const context = noriHistory([...past, ...recent, { ...ask, personaId: 'other' }], '小鱼叫什么？')
  assert.equal(context.history.length, 200)
  assert.match(context.summary, /泡泡/)
  assert.doesNotMatch(context.summary, /密码|未完成/)
  assert.equal(noriHistory([...past, ...recent], '天气如何').summary, '')
  assert.equal(noriHistory(Array(50).fill({ ...ask, content: 'a'.repeat(1200) }), 'hi').history.length, 40)
})
