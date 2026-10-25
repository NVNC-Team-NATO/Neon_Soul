import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { PersistedMemoryState } from '../src/desktop.ts'
import { NoriExpressionRuntime } from '../src/live2d/nori-expression-runtime.ts'
import { saveIncompleteReply, type PendingReply } from '../src/pending-reply.ts'
import { usePersonaStore } from '../src/store/usePersonaStore.ts'

const initial = usePersonaStore.getInitialState()
afterEach(() => usePersonaStore.setState(initial, true))

function seed() {
  usePersonaStore.getState().completeReply('nori', 'nori-completed', 'Nori private history.', '07_Smile', 1)
  usePersonaStore.getState().syncPersona('nyx-07')
  usePersonaStore.getState().completeReply('nyx-07', 'nyx-completed', 'Nyx private history.', undefined, 1)
  usePersonaStore.getState().syncPersona('nori')
  return usePersonaStore.getState()
}

function snapshot(): PersistedMemoryState {
  const state = usePersonaStore.getState()
  return JSON.parse(JSON.stringify({
    personas: state.personas, currentPersonaId: state.currentPersona.id,
    affinityVersion: 1, affinities: state.affinities, messages: state.messages,
    conversations: state.conversations, activeConversationId: state.activeConversationId,
    systemLogs: state.systemLogs, memoryClearId: state.memoryClearId,
  })) as PersistedMemoryState
}

test('current memory clearing deletes its records and score while preserving other roles and definitions', () => {
  const before = seed()
  before.clearMemory('current')
  const state = usePersonaStore.getState()
  assert.deepEqual(state.messages, [])
  assert.strictEqual(state.messages, state.conversations.nori)
  assert.equal(state.affinities.nori, 0)
  assert.equal(state.affinities['nyx-07'], 1)
  assert.strictEqual(state.conversations['nyx-07'], before.conversations['nyx-07'])
  assert.strictEqual(state.personas, before.personas)
  assert.strictEqual(state.currentPersona, before.currentPersona)
  assert.strictEqual(state.themeConfig, before.themeConfig)
  assert.strictEqual(state.completedTurnIds, before.completedTurnIds)
  assert.equal(state.conversationRevision, before.conversationRevision + 1)
  assert.ok(state.memoryClearId)
  state.syncPersona('nyx-07')
  usePersonaStore.getState().syncPersona('nori')
  assert.deepEqual(usePersonaStore.getState().messages, [], 'revisiting a cleared role must not add a greeting')
})

test('all memory clearing empties every archive and score without removing roles or their selection', () => {
  const before = seed()
  before.clearMemory('all')
  const state = usePersonaStore.getState()
  assert.deepEqual(state.messages, [])
  assert.ok(Object.values(state.conversations).every((messages) => messages.length === 0))
  assert.ok(Object.values(state.affinities).every((score) => score === 0))
  assert.strictEqual(state.personas, before.personas)
  assert.strictEqual(state.currentPersona, before.currentPersona)
  assert.strictEqual(state.completedTurnIds, before.completedTurnIds)
  for (const persona of state.personas) {
    usePersonaStore.getState().syncPersona(persona.id)
    assert.deepEqual(usePersonaStore.getState().messages, [])
  }
})

test('clearing a tool-selected role retires the shared working view without deleting its original owner archive', () => {
  seed().syncPersona('nyx-07', true)
  usePersonaStore.getState().addMessage('construct', 'A tool-selected reply in the original task.')
  const before = usePersonaStore.getState()
  assert.equal(before.activeConversationId, 'nori')
  before.clearMemory('current')
  const state = usePersonaStore.getState()
  assert.equal(state.currentPersona.id, 'nyx-07')
  assert.equal(state.activeConversationId, 'nyx-07')
  assert.deepEqual(state.messages, [])
  assert.deepEqual(state.conversations['nyx-07'], [])
  assert.strictEqual(state.conversations.nori, before.messages)
  assert.equal(state.affinities.nori, 1)
  assert.equal(state.affinities['nyx-07'], 0)
  state.addMessage('operator', 'A new private Nyx conversation.')
  assert.strictEqual(usePersonaStore.getState().conversations.nori, before.messages)
  usePersonaStore.getState().syncPersona('nori')
  assert.strictEqual(usePersonaStore.getState().messages, before.messages)
})

test('JSON reload preserves cleared current/all histories and scores without restoring greetings', () => {
  for (const scope of ['current', 'all'] as const) {
    usePersonaStore.setState(initial, true)
    seed().clearMemory(scope)
    const saved = snapshot()
    usePersonaStore.setState(initial, true)
    usePersonaStore.getState().replacePersistedState(saved)
    const restored = usePersonaStore.getState()
    assert.deepEqual(restored.messages, [])
    assert.equal(restored.affinities.nori, 0)
    assert.equal(restored.affinities['nyx-07'], scope === 'all' ? 0 : 1)
    assert.equal(restored.memoryClearId, saved.memoryClearId)
    restored.syncPersona('nyx-07')
    assert.equal(usePersonaStore.getState().messages.length === 0, scope === 'all')
    usePersonaStore.getState().syncPersona('nori')
    assert.deepEqual(usePersonaStore.getState().messages, [])
  }
})

test('a new clear event resets an already-empty peer once, including manual expression state and completed-turn deduplication', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  seed().clearMemory('current')
  const peerBefore = usePersonaStore.getState()
  peerBefore.clearMemory('current')
  const incoming = snapshot()
  assert.notEqual(incoming.memoryClearId, peerBefore.memoryClearId)
  usePersonaStore.setState(peerBefore, true)
  const runtime = new NoriExpressionRuntime()
  t.after(() => runtime.dispose())
  runtime.select('Sleep')
  peerBefore.applyLiveState(incoming)
  const after = usePersonaStore.getState()
  assert.equal(after.conversationRevision, peerBefore.conversationRevision + 1)
  assert.deepEqual(after.messages, [])
  assert.deepEqual(runtime.snapshot(), { expression: '00_Default', mode: 'automatic' })
  assert.equal(after.completedTurnIds.has('nori-completed'), true)
  after.completeReply('nori', 'nori-completed', 'Replayed erased reply.', undefined, 1)
  assert.strictEqual(usePersonaStore.getState(), after)
  after.applyLiveState(incoming)
  assert.equal(usePersonaStore.getState().conversationRevision, after.conversationRevision)
  t.mock.timers.tick(60_000)
  assert.deepEqual(runtime.snapshot(), { expression: '00_Default', mode: 'automatic' })
})

test('clearing invalidates pending work and prevents stale partials and completed turn replays from restoring erased text', () => {
  const before = seed()
  const request: PendingReply = {
    aborter: new AbortController(), personaId: 'nori', conversationRevision: before.conversationRevision,
    generatedContent: 'A generated unfinished reply.[[affinity:+1]]',
  }
  const unsubscribe = usePersonaStore.subscribe((state) => {
    if (state.conversationRevision !== request.conversationRevision) request.aborter.abort()
  })
  try {
    before.clearMemory('current')
    assert.equal(request.aborter.signal.aborted, true)
    const cleared = usePersonaStore.getState()
    saveIncompleteReply(request, '[Incomplete]')
    cleared.completeReply('nori', 'nori-completed', 'A late replay.', '07_Smile', 1, 'nod')
    assert.strictEqual(usePersonaStore.getState(), cleared)
    assert.deepEqual(cleared.messages, [])
    assert.equal(cleared.affinities.nori, 0)
  } finally { unsubscribe() }
})
