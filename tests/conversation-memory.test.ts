import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { PersistedMemoryState } from '../src/desktop.ts'
import { NoriExpressionRuntime } from '../src/live2d/nori-expression-runtime.ts'
import { usePersonaStore } from '../src/store/usePersonaStore.ts'
import type { TerminalMessage } from '../src/types.ts'

const initial = usePersonaStore.getInitialState()
afterEach(() => usePersonaStore.setState(initial, true))

function snapshot(): PersistedMemoryState {
  const state = usePersonaStore.getState()
  return {
    personas: state.personas, currentPersonaId: state.currentPersona.id,
    messages: state.messages, conversations: state.conversations,
    activeConversationId: state.activeConversationId,
    affinities: state.affinities, affinityVersion: 1, systemLogs: state.systemLogs,
  }
}

function roundTrip(state: PersistedMemoryState = snapshot()): PersistedMemoryState {
  const saved = JSON.parse(JSON.stringify(state)) as PersistedMemoryState
  usePersonaStore.setState(initial, true)
  usePersonaStore.getState().replacePersistedState(saved)
  return saved
}

function reply(personaId: string, turnId: string, content: string) {
  usePersonaStore.getState().completeReply(personaId, turnId, content, undefined, 1)
}

test('clicking the current persona is a complete no-op that preserves messages, score and active request identity', () => {
  usePersonaStore.getState().addMessage('operator', 'Please remember this fixture.')
  reply('nori', 'same-role-turn', 'A reply that must stay.')
  const before = usePersonaStore.getState()
  let notifications = 0
  const unsubscribe = usePersonaStore.subscribe(() => { notifications += 1 })
  try {
    before.syncPersona('nori')
    before.syncPersona('argnori')
    before.syncPersona('nori', true)
    assert.strictEqual(usePersonaStore.getState(), before)
    assert.strictEqual(before.messages, before.conversations.nori)
    assert.equal(notifications, 0)
  } finally { unsubscribe() }
})

test('normal A to B to A switches restore each conversation and never add another greeting', () => {
  usePersonaStore.getState().addMessage('operator', 'Nori fixture question.')
  reply('nori', 'a-turn', 'Nori fixture answer.')
  const a = usePersonaStore.getState().messages
  usePersonaStore.getState().syncPersona('nyx-07')
  const firstGreeting = usePersonaStore.getState().messages[0]
  usePersonaStore.getState().addMessage('operator', 'Nyx fixture question.')
  reply('nyx-07', 'b-turn', 'Nyx fixture answer.')
  const b = usePersonaStore.getState().messages
  for (let index = 0; index < 3; index += 1) {
    usePersonaStore.getState().syncPersona('nori')
    assert.strictEqual(usePersonaStore.getState().messages, a)
    usePersonaStore.getState().syncPersona('nyx-07')
    assert.strictEqual(usePersonaStore.getState().messages, b)
  }
  assert.equal(b.filter(({ id }) => id === firstGreeting.id).length, 1)
  assert.equal(b.length, 3)
  assert.equal(usePersonaStore.getState().affinities.nori, 1)
  assert.equal(usePersonaStore.getState().affinities['nyx-07'], 1)
})

test('JSON restart restores selected and inactive histories, scores and turn-id deduplication', () => {
  usePersonaStore.getState().addMessage('operator', 'Persist A.')
  reply('nori', 'persist-a', 'Saved A answer.')
  const a = [...usePersonaStore.getState().messages]
  usePersonaStore.getState().syncPersona('seraphine')
  reply('seraphine', 'persist-b', 'Saved B answer.')
  const b = [...usePersonaStore.getState().messages]
  roundTrip()
  let restored = usePersonaStore.getState()
  assert.equal(restored.currentPersona.id, 'seraphine')
  assert.equal(restored.activeConversationId, 'seraphine')
  assert.deepEqual(restored.messages, b)
  assert.deepEqual(restored.conversations.nori, a)
  assert.ok(restored.completedTurnIds.has('persist-a'))
  assert.ok(restored.completedTurnIds.has('persist-b'))
  restored.syncPersona('nori')
  restored = usePersonaStore.getState()
  assert.deepEqual(restored.messages, a)
  restored.completeReply('nori', 'persist-a', 'Duplicate after restarting.', undefined, 1)
  assert.strictEqual(usePersonaStore.getState(), restored)
  assert.equal(restored.affinities.nori, 1)
  assert.equal(restored.affinities.seraphine, 1)
})

test('injection archives the existing role and gives only the new role a first greeting', () => {
  usePersonaStore.getState().addMessage('operator', 'Keep the old role.')
  const previous = usePersonaStore.getState().messages
  usePersonaStore.getState().injectData('name: Fixture navigator\nKeep a calm voice.')
  const injected = usePersonaStore.getState()
  const id = injected.currentPersona.id
  assert.equal(injected.activeConversationId, id)
  assert.strictEqual(injected.conversations.nori, previous)
  assert.equal(injected.messages.length, 1)
  const greeting = injected.messages[0].id
  injected.syncPersona('nori')
  assert.strictEqual(usePersonaStore.getState().messages, previous)
  usePersonaStore.getState().syncPersona(id)
  assert.equal(usePersonaStore.getState().messages[0].id, greeting)
  assert.equal(usePersonaStore.getState().messages.length, 1)
})

test('legacy global messages migrate intact to the saved role without inventing author tags', () => {
  const legacy: TerminalMessage[] = [
    { id: 'legacy-user', sender: 'operator', content: 'An unattributed legacy fixture.', time: '10:00' },
    { id: 'legacy-reply', sender: 'construct', content: 'Keep every old paragraph.', time: '10:01', turnId: 'legacy-done' },
  ]
  usePersonaStore.getState().replacePersistedState({
    personas: initial.personas, currentPersonaId: 'seraphine', messages: legacy, systemLogs: [],
    affinities: { seraphine: 9 }, affinityVersion: 1,
  })
  const migrated = usePersonaStore.getState()
  assert.strictEqual(migrated.messages, legacy)
  assert.strictEqual(migrated.conversations.seraphine, legacy)
  assert.equal(Object.hasOwn(legacy[0], 'personaId'), false)
  migrated.syncPersona('nori')
  usePersonaStore.getState().syncPersona('seraphine')
  assert.strictEqual(usePersonaStore.getState().messages, legacy)
  const restored = roundTrip()
  assert.deepEqual(restored.messages, legacy)
  assert.ok(usePersonaStore.getState().completedTurnIds.has('legacy-done'))
})

test('an explicitly imported vault replaces old archives instead of leaking another vault into it', () => {
  usePersonaStore.getState().syncPersona('nyx-07')
  usePersonaStore.getState().addMessage('operator', 'Old vault fixture.')
  usePersonaStore.getState().replacePersistedState({
    personas: initial.personas, currentPersonaId: 'nori', messages: [], systemLogs: [],
  })
  assert.deepEqual(usePersonaStore.getState().conversations, { nori: [] })
  assert.deepEqual(usePersonaStore.getState().messages, [])
})

test('agent switches retain full task history without overwriting a target role private conversation', () => {
  usePersonaStore.getState().addMessage('operator', 'Task from A.')
  const a = usePersonaStore.getState().messages
  usePersonaStore.getState().syncPersona('nyx-07')
  usePersonaStore.getState().addMessage('operator', 'Separate B conversation.')
  const privateB = usePersonaStore.getState().messages
  usePersonaStore.getState().syncPersona('nori')
  const revision = usePersonaStore.getState().conversationRevision
  usePersonaStore.getState().syncPersona('nyx-07', true)
  const switched = usePersonaStore.getState()
  assert.strictEqual(switched.messages, a)
  assert.strictEqual(switched.conversations['nyx-07'], privateB)
  assert.equal(switched.activeConversationId, 'nori')
  assert.equal(switched.conversationRevision, revision)
  reply('nyx-07', 'task-b-reply', 'B contributes to A task.')
  const fullTask = usePersonaStore.getState().messages
  assert.equal(fullTask.at(-1)?.personaId, 'nyx-07')
  assert.strictEqual(usePersonaStore.getState().conversations.nori, fullTask)
  usePersonaStore.getState().syncPersona('seraphine')
  usePersonaStore.getState().syncPersona('nyx-07')
  assert.strictEqual(usePersonaStore.getState().messages, privateB)
  usePersonaStore.getState().syncPersona('nori')
  assert.strictEqual(usePersonaStore.getState().messages, fullTask)
  assert.equal(usePersonaStore.getState().affinities['nyx-07'], 1)
})

test('restarting during a tool-directed persona switch preserves task ownership and both histories', () => {
  usePersonaStore.getState().syncPersona('nyx-07')
  usePersonaStore.getState().addMessage('operator', 'B private fixture.')
  const privateB = [...usePersonaStore.getState().messages]
  usePersonaStore.getState().syncPersona('nori')
  usePersonaStore.getState().addMessage('operator', 'A task fixture.')
  usePersonaStore.getState().syncPersona('nyx-07', true)
  reply('nyx-07', 'tool-before-restart', 'Task continuation fixture.')
  const fullTask = [...usePersonaStore.getState().messages]
  roundTrip()
  const restored = usePersonaStore.getState()
  assert.equal(restored.currentPersona.id, 'nyx-07')
  assert.equal(restored.activeConversationId, 'nori')
  assert.deepEqual(restored.messages, fullTask)
  assert.deepEqual(restored.conversations['nyx-07'], privateB)
  restored.syncPersona('nyx-07')
  assert.strictEqual(usePersonaStore.getState(), restored)
  restored.syncPersona('seraphine')
  usePersonaStore.getState().syncPersona('nyx-07')
  assert.deepEqual(usePersonaStore.getState().messages, privateB)
  usePersonaStore.getState().syncPersona('nori')
  assert.deepEqual(usePersonaStore.getState().messages, fullTask)
})

test('a saved empty conversation stays empty on return instead of receiving duplicate greetings', () => {
  usePersonaStore.getState().replacePersistedState({ ...snapshot(), messages: [], conversations: { nori: [] } })
  usePersonaStore.getState().syncPersona('nyx-07')
  usePersonaStore.getState().syncPersona('nori')
  assert.deepEqual(usePersonaStore.getState().messages, [])
  roundTrip()
  assert.deepEqual(usePersonaStore.getState().conversations.nori, [])
})

test('live updates preserve role references and current expression while refreshing inactive archives', () => {
  const runtime = new NoriExpressionRuntime()
  try {
    usePersonaStore.getState().addMessage('construct', 'A real live fixture reply.', '03_Angry')
    assert.equal(runtime.snapshot().expression, '03_Angry')
    const before = usePersonaStore.getState()
    const incoming = JSON.parse(JSON.stringify(snapshot())) as PersistedMemoryState
    incoming.conversations!['nyx-07'] = [{ id: 'peer-b', sender: 'construct', content: 'B peer fixture.', time: '10:00', personaId: 'nyx-07', turnId: 'peer-b-turn' }]
    before.applyLiveState(incoming)
    const after = usePersonaStore.getState()
    assert.strictEqual(after.personas, before.personas)
    assert.strictEqual(after.currentPersona, before.currentPersona)
    assert.equal(after.conversationRevision, before.conversationRevision)
    assert.deepEqual(after.conversations['nyx-07'], incoming.conversations!['nyx-07'])
    assert.ok(after.completedTurnIds.has('peer-b-turn'))
    assert.equal(runtime.snapshot().expression, '03_Angry')
  } finally { runtime.dispose() }
})

test('an old peer carrying only global messages cannot remove already archived inactive conversations', () => {
  usePersonaStore.getState().syncPersona('nyx-07')
  usePersonaStore.getState().addMessage('operator', 'Keep B when an older peer saves.')
  const b = usePersonaStore.getState().messages
  usePersonaStore.getState().syncPersona('nori')
  const incoming = snapshot()
  delete incoming.conversations
  delete incoming.activeConversationId
  incoming.messages = [...incoming.messages, { id: 'peer-new', sender: 'construct', content: 'Only global messages supplied.', time: '10:00', personaId: 'nori' }]
  usePersonaStore.getState().applyLiveState(incoming)
  assert.strictEqual(usePersonaStore.getState().conversations['nyx-07'], b)
  assert.equal(usePersonaStore.getState().messages.at(-1)?.id, 'peer-new')
})

test('an older peer switching roles retains archived conversations while replacing the active one silently', () => {
  usePersonaStore.getState().addMessage('operator', 'A stays archived when an old peer changes roles.')
  const a = usePersonaStore.getState().messages
  usePersonaStore.getState().syncPersona('nyx-07')
  usePersonaStore.getState().addMessage('operator', 'B also stays archived.')
  const b = usePersonaStore.getState().messages
  usePersonaStore.getState().syncPersona('nori')
  const incoming = snapshot()
  delete incoming.conversations
  delete incoming.activeConversationId
  incoming.currentPersonaId = 'seraphine'
  incoming.messages = [{ id: 'legacy-peer-role', sender: 'construct', content: 'C from an older peer.', time: '10:00', personaId: 'seraphine', turnId: 'legacy-peer-turn' }]
  const revision = usePersonaStore.getState().conversationRevision
  usePersonaStore.getState().applyLiveState(incoming)
  const restored = usePersonaStore.getState()
  assert.equal(restored.currentPersona.id, 'seraphine')
  assert.equal(restored.conversationRevision, revision + 1)
  assert.strictEqual(restored.conversations.nori, a)
  assert.strictEqual(restored.conversations['nyx-07'], b)
  assert.strictEqual(restored.messages, incoming.messages)
  assert.ok(restored.completedTurnIds.has('legacy-peer-turn'))
  restored.syncPersona('nori')
  assert.strictEqual(usePersonaStore.getState().messages, a)
})

test('legacy ARGNori archive keys migrate once without dropping either saved alias history', () => {
  const legacy: TerminalMessage = { id: 'legacy-nori', sender: 'construct', content: 'Legacy alias fixture.', time: '10:00' }
  const canonical: TerminalMessage = { id: 'current-nori', sender: 'construct', content: 'Canonical fixture.', time: '10:01', personaId: 'nori' }
  for (const archives of [{ argnori: [legacy], nori: [canonical] }, { nori: [canonical], argnori: [legacy] }]) {
    usePersonaStore.getState().replacePersistedState({
      ...snapshot(), currentPersonaId: 'seraphine', activeConversationId: 'seraphine', messages: [], conversations: archives,
    })
    const state = usePersonaStore.getState()
    assert.equal(Object.hasOwn(state.conversations, 'argnori'), false)
    assert.deepEqual(state.conversations.nori.map(({ id }) => id), ['current-nori', 'legacy-nori'])
    state.syncPersona('nori')
    assert.equal(usePersonaStore.getState().messages.length, 2)
    assert.equal(Object.hasOwn(usePersonaStore.getState().messages[1], 'personaId'), false)
  }
})

test('restoring and returning to a conversation never replays its old expression or native motion', () => {
  const runtime = new NoriExpressionRuntime()
  try {
    usePersonaStore.getState().completeReply('nori', 'saved-angry', 'An old angry fixture reply.', '03_Angry', 0, 'angry')
    assert.equal(runtime.snapshot().expression, '03_Angry')
    const saved = JSON.parse(JSON.stringify(snapshot())) as PersistedMemoryState
    usePersonaStore.getState().syncPersona('nyx-07')
    usePersonaStore.getState().syncPersona('nori')
    assert.equal(runtime.snapshot().expression, '00_Default')
    usePersonaStore.getState().replacePersistedState(saved)
    assert.equal(runtime.snapshot().expression, '00_Default')
    assert.equal(usePersonaStore.getState().messages.at(-1)?.motion, 'angry', 'saved metadata stays intact but is not replayed')
  } finally { runtime.dispose() }
})
