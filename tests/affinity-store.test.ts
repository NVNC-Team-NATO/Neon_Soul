import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { PersistedMemoryState } from '../src/desktop.ts'
import { usePersonaStore } from '../src/store/usePersonaStore.ts'

const initial = usePersonaStore.getInitialState()
afterEach(() => usePersonaStore.setState(initial, true))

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

test('history resets and persona injection invalidate the conversation, but explicit tool switches preserve it', () => {
  const before = usePersonaStore.getState().conversationRevision
  usePersonaStore.getState().syncPersona('nori')
  assert.equal(usePersonaStore.getState().conversationRevision, before + 1)
  const history = usePersonaStore.getState().messages
  usePersonaStore.getState().syncPersona('seraphine', true)
  assert.equal(usePersonaStore.getState().conversationRevision, before + 1)
  assert.equal(usePersonaStore.getState().messages, history)
  usePersonaStore.getState().syncPersona('nori', true)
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
