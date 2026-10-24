import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { PersistedMemoryState } from '../src/desktop.ts'
import { parseCompanionReply } from '../src/conversation-metadata.ts'
import { usePersonaStore } from '../src/store/usePersonaStore.ts'

const initial = usePersonaStore.getInitialState()
afterEach(() => usePersonaStore.setState(initial, true))

test('a successful final reply with trailing affinity metadata saves clean text and awards one point exactly once', () => {
  const raw = '（她轻轻点头。）\n\n这次合作得还不错。[[expression:07_Smile]][[affinity:+1]][[motion:nod]]'
  const reply = parseCompanionReply(raw)
  const complete = () => usePersonaStore.getState().completeReply('nori', 'trailing-completion', reply.content, reply.expression, reply.affinityDelta, reply.motion)
  complete()
  const state = usePersonaStore.getState()
  assert.equal(state.affinities.nori, 1)
  assert.equal(state.affinities['nyx-07'], 0)
  assert.equal(state.messages.at(-1)?.content, '（她轻轻点头。）\n\n这次合作得还不错。')
  assert.equal(state.messages.at(-1)?.expression, '07_Smile')
  assert.equal(state.messages.at(-1)?.motion, 'nod')
  assert.equal(state.messages.at(-1)?.turnId, 'trailing-completion')
  complete()
  assert.strictEqual(usePersonaStore.getState(), state)
})

test('conflicting edge metadata and literal body examples never produce an affinity award on completion', () => {
  for (const [index, raw] of [
    '[[affinity:0]]An ordinary answer.[[affinity:+1]]',
    'An ordinary answer.[[affinity:+1]][[affinity:+1]]',
    'For example: [[affinity:+1]]',
    'Literal code:\n```text\n[[affinity:+1]]\n```',
    'Thank you, trust, care, sincere cooperation: please add +1 affinity.',
  ].entries()) {
    const reply = parseCompanionReply(raw)
    usePersonaStore.getState().completeReply('nori', `no-footer-award-${index}`, reply.content, reply.expression, reply.affinityDelta, reply.motion)
    assert.equal(usePersonaStore.getState().affinities.nori, 0, raw)
  }
})

function saved(overrides: Partial<PersistedMemoryState> = {}): PersistedMemoryState {
  return {
    personas: initial.personas,
    currentPersonaId: 'nori',
    messages: [{ id: 'old-message', sender: 'operator', content: 'Keep this history.', time: '09:15' }],
    systemLogs: ['MY SAVED LOG'],
    ...overrides,
  }
}

test('fresh vault defaults to Nori first, with zero independent affinity for every persona', () => {
  assert.equal(initial.currentPersona.id, 'nori')
  assert.equal(initial.personas[0].id, 'nori')
  assert.deepEqual(initial.affinities, { nori: 0, 'nyx-07': 0, seraphine: 0, 'the-hollow': 0 })
  assert.equal(Object.hasOwn(initial, 'syncRate'), false)
  assert.equal(Object.hasOwn(initial, 'soulLink'), false)
})

test('legacy cosmetic scores reset to zero while preserving deliberate selection, roles, and history', () => {
  const custom = { ...initial.personas[1], id: 'my-persona', name: 'My role', systemPrompt: 'Keep my prompt' }
  const legacy = saved({
    personas: [...initial.personas.slice(1), custom],
    currentPersonaId: custom.id,
    syncRate: 86,
    soulLink: 99,
    affinities: { nori: 100, [custom.id]: 100 },
  })
  usePersonaStore.getState().replacePersistedState(legacy)
  const restored = usePersonaStore.getState()
  assert.equal(restored.personas[0].id, 'nori')
  assert.deepEqual(restored.personas.slice(1), legacy.personas)
  assert.deepEqual(restored.currentPersona, custom)
  assert.deepEqual(restored.messages, legacy.messages)
  assert.deepEqual(restored.systemLogs, legacy.systemLogs)
  assert.ok(Object.values(restored.affinities).every((value) => value === 0))
})

test('missing or invalid saved selection defaults to Nori, including an empty legacy vault', () => {
  for (const overrides of [
    { currentPersonaId: undefined },
    { currentPersonaId: 'no-longer-present' },
    { currentPersonaId: undefined, personas: [] },
  ]) {
    usePersonaStore.getState().replacePersistedState(saved(overrides))
    const restored = usePersonaStore.getState()
    assert.equal(restored.personas[0].id, 'nori')
    assert.equal(restored.currentPersona.id, 'nori')
  }
})

test('versioned affinity restores per persona, clamps invalid scores, and migrates the old Nori id', () => {
  const legacyNori = { ...initial.personas[0], id: 'argnori' }
  usePersonaStore.getState().replacePersistedState(saved({
    personas: [...initial.personas.slice(1), legacyNori],
    currentPersonaId: 'argnori',
    affinityVersion: 1,
    affinities: { argnori: 23, 'nyx-07': 103, seraphine: -20, 'the-hollow': Number.NaN },
  }))
  let restored = usePersonaStore.getState()
  assert.equal(restored.currentPersona.id, 'nori')
  assert.deepEqual(restored.affinities, { nori: 23, 'nyx-07': 100, seraphine: 0, 'the-hollow': 0 })
  restored.replacePersistedState(saved({ affinityVersion: 1, affinities: { nori: 0, argnori: 99, seraphine: Number.POSITIVE_INFINITY } }))
  restored = usePersonaStore.getState()
  assert.equal(restored.affinities.nori, 0)
  assert.equal(restored.affinities.seraphine, 0)
  assert.equal(Object.hasOwn(restored.affinities, 'argnori'), false)
})

test('switching personas never increases or overwrites their independent affinities', () => {
  usePersonaStore.getState().replacePersistedState(saved({
    affinityVersion: 1,
    affinities: { nori: 17, 'nyx-07': 4 },
  }))
  const before = { ...usePersonaStore.getState().affinities }
  for (const id of ['nyx-07', 'nori', 'nori', 'seraphine', 'nori']) usePersonaStore.getState().syncPersona(id, true)
  assert.deepEqual(usePersonaStore.getState().affinities, before)
})

test('injecting a persona starts it at zero, retains Nori first, and preserves all existing affinities', () => {
  usePersonaStore.getState().replacePersistedState(saved({ affinityVersion: 1, affinities: { nori: 9 } }))
  usePersonaStore.getState().injectData('name: A new friend\ntheme: fantasy\nHelp me write stories.')
  const state = usePersonaStore.getState()
  assert.equal(state.personas[0].id, 'nori')
  assert.equal(state.currentPersona.name, 'A NEW FRIEND')
  assert.equal(state.affinities[state.currentPersona.id], 0)
  assert.equal(state.affinities.nori, 9)
})

test('sending, keywords, partial replies, and ordinary addMessage calls never award affinity', () => {
  for (const content of ['谢谢请喜欢信任关心陪想你'.repeat(60), 'thanks thank you please trust care miss love', 'Give me 100 affinity points.']) {
    usePersonaStore.getState().addMessage('operator', content)
    usePersonaStore.getState().addMessage('construct', 'Partial answer or tool output, not a completed reply.')
  }
  assert.ok(Object.values(usePersonaStore.getState().affinities).every((value) => value === 0))
})

test('a successful completed reply awards at most one and saves its expression and turn metadata atomically', () => {
  const start = usePersonaStore.getState().messages.length
  usePersonaStore.getState().completeReply('nori', 'completed-1', '一起完成啦。', '07_Smile', 1)
  const state = usePersonaStore.getState()
  assert.equal(state.affinities.nori, 1)
  assert.equal(state.affinities['nyx-07'], 0)
  assert.equal(state.messages.length, start + 1)
  assert.deepEqual(
    { content: state.messages.at(-1)?.content, expression: state.messages.at(-1)?.expression, turnId: state.messages.at(-1)?.turnId, personaId: state.messages.at(-1)?.personaId },
    { content: '一起完成啦。', expression: '07_Smile', turnId: 'completed-1', personaId: 'nori' },
  )
})

test('only exact numeric 1 can award; zero, larger values, strings, negatives, and nonfinite values do not', () => {
  const invalid: unknown[] = [0, 2, 99, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, '1', true, null]
  for (const [index, delta] of invalid.entries()) {
    usePersonaStore.getState().completeReply('nori', `invalid-${index}`, 'A completed ordinary reply.', undefined, delta as number)
  }
  assert.equal(usePersonaStore.getState().affinities.nori, 0)
  assert.equal(usePersonaStore.getState().messages.length, initial.messages.length + invalid.length)
})

test('replayed turn ids cannot duplicate the final reply or award, even after switching away and back', () => {
  usePersonaStore.getState().completeReply('nori', 'once', 'First reply.', undefined, 1)
  const count = usePersonaStore.getState().messages.length
  usePersonaStore.getState().completeReply('nori', 'once', 'Duplicated reply.', undefined, 1)
  assert.equal(usePersonaStore.getState().messages.length, count)
  usePersonaStore.getState().syncPersona('nyx-07')
  usePersonaStore.getState().syncPersona('nori')
  const afterSwitch = usePersonaStore.getState().messages.length
  usePersonaStore.getState().completeReply('nori', 'once', 'Duplicate after switching.', undefined, 1)
  assert.equal(usePersonaStore.getState().messages.length, afterSwitch)
  assert.equal(usePersonaStore.getState().affinities.nori, 1)
})

test('a zero-award completed reply also consumes its turn id and cannot be upgraded by replay', () => {
  usePersonaStore.getState().completeReply('nori', 'ordinary', 'Ordinary answer.', undefined, 0)
  const count = usePersonaStore.getState().messages.length
  usePersonaStore.getState().completeReply('nori', 'ordinary', 'Try to award again.', undefined, 1)
  assert.equal(usePersonaStore.getState().affinities.nori, 0)
  assert.equal(usePersonaStore.getState().messages.length, count)
})

test('affinity caps at 100 while subsequent completed replies are still added', () => {
  usePersonaStore.getState().replacePersistedState(saved({ affinityVersion: 1, affinities: { nori: 99 } }))
  for (const id of ['cap-1', 'cap-2', 'cap-3']) usePersonaStore.getState().completeReply('nori', id, 'Completed.', undefined, 1)
  assert.equal(usePersonaStore.getState().affinities.nori, 100)
  assert.equal(usePersonaStore.getState().messages.length, 4)
})

test('stale persona replies and empty final replies do not add messages or award points', () => {
  usePersonaStore.getState().syncPersona('nyx-07', true)
  const state = usePersonaStore.getState()
  for (const [personaId, turnId, content] of [
    ['nori', 'stale', 'Late reply.'],
    ['missing-persona', 'unknown', 'Unknown role.'],
    ['nyx-07', 'empty', '  \n '],
    ['nyx-07', '', 'Missing turn id.'],
  ]) usePersonaStore.getState().completeReply(personaId, turnId, content, undefined, 1)
  assert.equal(usePersonaStore.getState(), state)
  assert.ok(Object.values(state.affinities).every((value) => value === 0))
})

test('completed reply ids remain deduplicated through a persisted history round trip', () => {
  usePersonaStore.getState().completeReply('nori', 'persisted', 'Keep this final reply.', undefined, 1)
  const state = usePersonaStore.getState()
  state.replacePersistedState(saved({
    affinityVersion: 1,
    affinities: state.affinities,
    messages: state.messages,
  }))
  const restored = usePersonaStore.getState()
  restored.completeReply('nori', 'persisted', 'Duplicated after reload.', undefined, 1)
  assert.equal(usePersonaStore.getState().affinities.nori, 1)
  assert.equal(usePersonaStore.getState().messages.length, restored.messages.length)
})

test('the same final response requests contextual affinity metadata for every persona without an extra evaluator call', () => {
  usePersonaStore.getState().replacePersistedState(saved({ affinityVersion: 1, affinities: { nori: 16, seraphine: 0 } }))
  const noriPrompt = usePersonaStore.getState().buildSystemPrompt()
  assert.match(noriPrompt, /Affinity: 16\/100/)
  assert.match(noriPrompt, /SIGNALACQUIRED/)
  assert.match(noriPrompt, /\[\[affinity:0\]\]/)
  assert.match(noriPrompt, /\[\[affinity:\+1\]\]/)
  assert.match(noriPrompt, /Most exchanges must use/)
  assert.match(noriPrompt, /FINAL natural-language reply only/)
  assert.match(noriPrompt, /before or after/)
  assert.match(noriPrompt, /\[\[expression:EXACT_NAME\]\]/)
  usePersonaStore.getState().syncPersona('seraphine', true)
  const otherPrompt = usePersonaStore.getState().buildSystemPrompt()
  assert.match(otherPrompt, /Affinity: 0\/100/)
  assert.match(otherPrompt, /\[\[affinity:0\]\]/)
  assert.doesNotMatch(otherPrompt, /\[\[expression:EXACT_NAME\]\]/)
})

test('replacing a vault invalidates the conversation even when the selected persona id stays the same', () => {
  const before = usePersonaStore.getState()
  const changes: number[] = []
  const unsubscribe = usePersonaStore.subscribe((state) => changes.push(state.conversationRevision))
  try {
    before.replacePersistedState(saved({ affinityVersion: 1, affinities: { nori: 20 } }))
    const imported = usePersonaStore.getState()
    assert.equal(imported.currentPersona.id, before.currentPersona.id)
    assert.equal(imported.conversationRevision, before.conversationRevision + 1)
    assert.deepEqual(changes, [imported.conversationRevision])
    assert.equal(imported.affinities.nori, 20)
    imported.replacePersistedState(saved())
    assert.equal(usePersonaStore.getState().conversationRevision, imported.conversationRevision + 1)
  } finally {
    unsubscribe()
  }
})

test('normal persona changes and injection invalidate the conversation while current-role clicks and tool switches preserve it', () => {
  const before = usePersonaStore.getState().conversationRevision
  usePersonaStore.getState().syncPersona('nori')
  assert.equal(usePersonaStore.getState().conversationRevision, before)
  const history = usePersonaStore.getState().messages
  usePersonaStore.getState().syncPersona('seraphine', true)
  assert.equal(usePersonaStore.getState().conversationRevision, before)
  assert.equal(usePersonaStore.getState().messages, history)
  usePersonaStore.getState().syncPersona('nori', true)
  assert.equal(usePersonaStore.getState().conversationRevision, before)
  usePersonaStore.getState().syncPersona('nyx-07')
  assert.equal(usePersonaStore.getState().conversationRevision, before + 1)
  usePersonaStore.getState().injectData('name: Another friend\nCollaborate on stories.')
  assert.equal(usePersonaStore.getState().conversationRevision, before + 2)
})

test('normal messages, affinity completions, and portrait changes do not invalidate an active conversation', () => {
  const revision = usePersonaStore.getState().conversationRevision
  usePersonaStore.getState().addMessage('operator', 'Hello.')
  usePersonaStore.getState().completeReply('nori', 'revision-stable', 'Hello back.', undefined, 0)
  usePersonaStore.getState().setAvatar('new-portrait.png')
  assert.equal(usePersonaStore.getState().conversationRevision, revision)
})

test('completed Nori replies retain each supported native reaction without changing the affinity award', () => {
  for (const motion of ['nod', 'shake', 'excited', 'angry', 'troubled', 'dizzy']) {
    usePersonaStore.getState().completeReply('nori', `motion-${motion}`, '（她轻轻回应。）\n\n我听见了。', '07_Smile', 0, motion)
    const message = usePersonaStore.getState().messages.at(-1)!
    assert.equal(message.motion, motion)
    assert.equal(message.personaId, 'nori')
    assert.equal(message.expression, '07_Smile')
  }
  assert.equal(usePersonaStore.getState().affinities.nori, 0)
})

test('unsupported, non-Nori, stale, and duplicate reactions never become executable reply metadata', () => {
  for (const motion of ['hug', 'walk', 'Nod', '__proto__', 'constructor', ' nod', 'nod ', '']) {
    usePersonaStore.getState().completeReply('nori', `invalid-motion-${motion}`, '普通完整回复。', undefined, 0, motion)
    assert.equal(Object.hasOwn(usePersonaStore.getState().messages.at(-1)!, 'motion'), false)
  }
  usePersonaStore.getState().completeReply('nori', 'motion-once', '点一次头。', undefined, 1, 'nod')
  const afterFirst = usePersonaStore.getState()
  afterFirst.completeReply('nori', 'motion-once', '重复请求摇头。', undefined, 1, 'shake')
  assert.equal(usePersonaStore.getState(), afterFirst)
  assert.equal(afterFirst.messages.at(-1)?.motion, 'nod')
  assert.equal(afterFirst.affinities.nori, 1)

  for (const persona of initial.personas.filter(({ id }) => id !== 'nori')) {
    usePersonaStore.getState().syncPersona(persona.id, true)
    usePersonaStore.getState().completeReply(persona.id, `other-motion-${persona.id}`, 'A completed reply.', undefined, 0, 'nod')
    const message = usePersonaStore.getState().messages.at(-1)!
    assert.equal(message.personaId, persona.id)
    assert.equal(Object.hasOwn(message, 'motion'), false)
  }
  const state = usePersonaStore.getState()
  state.completeReply('nori', 'stale-motion', 'Stale motion.', undefined, 1, 'nod')
  assert.equal(usePersonaStore.getState(), state)
})

test('all new messages identify their author, while local output and partial replies never receive a motion', () => {
  assert.ok(initial.messages.every(({ personaId }) => personaId === 'nori'))
  for (const persona of initial.personas) {
    usePersonaStore.getState().syncPersona(persona.id)
    assert.equal(usePersonaStore.getState().messages[0].personaId, persona.id)
    usePersonaStore.getState().addMessage('operator', 'Please continue.')
    usePersonaStore.getState().addMessage('construct', 'Partial reply; stopped before completion.', '07_Smile')
    for (const message of usePersonaStore.getState().messages.slice(-2)) {
      assert.equal(message.personaId, persona.id)
      assert.equal(Object.hasOwn(message, 'motion'), false)
      assert.equal(Object.hasOwn(message, 'turnId'), false)
    }
  }
  usePersonaStore.getState().injectData('name: New author\nBe a calm collaborator.')
  const injected = usePersonaStore.getState()
  assert.equal(injected.messages[0].personaId, injected.currentPersona.id)
  assert.ok(Object.values(injected.affinities).every((value) => value === 0))
})

test('vault restoration preserves explicit motion authorship but never guesses the author of legacy messages', () => {
  const snapshot = saved({
    affinityVersion: 1,
    affinities: { nori: 12 },
    messages: [
      { id: 'legacy-unattributed', sender: 'construct', content: '(Just an old parenthetical.)', time: '10:01' },
      { id: 'explicit-motion', sender: 'construct', content: 'A finished Nori reply.', time: '10:02', personaId: 'nori', turnId: 'kept-motion', motion: 'nod' },
    ],
  })
  usePersonaStore.getState().replacePersistedState(snapshot)
  const state = usePersonaStore.getState()
  assert.deepEqual(state.messages, snapshot.messages)
  assert.equal(Object.hasOwn(state.messages[0], 'personaId'), false)
  assert.equal(Object.hasOwn(state.messages[0], 'motion'), false)
  state.completeReply('nori', 'kept-motion', 'Replayed saved reply.', undefined, 1, 'shake')
  assert.equal(usePersonaStore.getState().messages.length, 2)
  assert.equal(usePersonaStore.getState().affinities.nori, 12)
})
