import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { PersistedMemoryState } from '../src/desktop.ts'
import { appendedConstructReplies } from '../src/live2d/reply-motions.ts'
import { usePersonaStore } from '../src/store/usePersonaStore.ts'
import type { TerminalMessage } from '../src/types.ts'

const initial = usePersonaStore.getInitialState()
afterEach(() => usePersonaStore.setState(initial, true))

function snapshot(): PersistedMemoryState {
  const state = usePersonaStore.getState()
  return JSON.parse(JSON.stringify({
    personas: state.personas,
    currentPersonaId: state.currentPersona.id,
    affinityVersion: 1,
    affinities: state.affinities,
    messages: state.messages,
    conversations: state.conversations,
    activeConversationId: state.activeConversationId,
    systemLogs: state.systemLogs,
  })) as PersistedMemoryState
}

function remoteReply(id = 'remote-reply'): TerminalMessage {
  return { id, sender: 'construct', content: '（她轻轻点头。）\n\n我听见了。', time: '10:20', personaId: 'nori', turnId: `turn-${id}`, expression: '07_Smile', motion: 'nod' }
}

/** Observe the reference boundary used by the mounted avatar and its public appended-reply helper. */
function watchReplies() {
  const replies: TerminalMessage[] = []
  const unsubscribe = usePersonaStore.subscribe((state, previous) => {
    if (state.personas !== previous.personas || state.currentPersona.id !== previous.currentPersona.id) return
    replies.push(...appendedConstructReplies(state.messages, previous.messages))
  })
  return { replies, unsubscribe }
}

test('a peer reply reaches the avatar observer once without resetting persona, theme, or the active conversation', () => {
  const before = usePersonaStore.getState()
  const incoming = snapshot()
  incoming.messages.push(
    { id: 'remote-operator', sender: 'operator', content: '继续吧。', time: '10:19', personaId: 'nori' },
    remoteReply(),
  )
  incoming.affinities = { ...incoming.affinities, nori: 1 }
  incoming.systemLogs = ['REMOTE COMPLETED REPLY']
  const watched = watchReplies()
  try {
    before.applyLiveState(incoming)
    const after = usePersonaStore.getState()
    assert.strictEqual(after.personas, before.personas)
    assert.strictEqual(after.currentPersona, before.currentPersona)
    assert.strictEqual(after.themeConfig, before.themeConfig)
    assert.equal(after.conversationRevision, before.conversationRevision)
    assert.strictEqual(after.messages, incoming.messages)
    assert.deepEqual(after.systemLogs, ['REMOTE COMPLETED REPLY'])
    assert.equal(after.affinities.nori, 1)
    assert.equal(after.completedTurnIds.has('turn-remote-reply'), true)
    assert.deepEqual(watched.replies.map(({ expression, motion, turnId }) => ({ expression, motion, turnId })), [
      { expression: '07_Smile', motion: 'nod', turnId: 'turn-remote-reply' },
    ])
    after.applyLiveState(JSON.parse(JSON.stringify(incoming)) as PersistedMemoryState)
    assert.equal(watched.replies.length, 1, 'a repeated snapshot must not replay a reply animation')
    assert.equal(usePersonaStore.getState().conversationRevision, before.conversationRevision)
    const stable = usePersonaStore.getState()
    stable.completeReply('nori', 'turn-remote-reply', 'A repeated final reply.', undefined, 1, 'shake')
    assert.strictEqual(usePersonaStore.getState(), stable, 'a peer-completed turn cannot be awarded or appended again')
  } finally { watched.unsubscribe() }
})

test('live JSON transport can omit undefined optional persona fields without resetting the imported custom role', () => {
  usePersonaStore.getState().injectData('name: My pilot\nHelp me explore the stars.')
  const before = usePersonaStore.getState()
  assert.ok(Object.hasOwn(before.currentPersona, 'avatarUrl'))
  const incoming = snapshot()
  assert.equal(Object.hasOwn(incoming.personas.find(({ id }) => id === before.currentPersona.id)!, 'avatarUrl'), false)
  incoming.messages.push({ id: 'custom-operator', sender: 'operator', content: 'Hello.', time: '10:30', personaId: before.currentPersona.id })
  before.applyLiveState(incoming)
  const after = usePersonaStore.getState()
  assert.strictEqual(after.personas, before.personas)
  assert.strictEqual(after.currentPersona, before.currentPersona)
  assert.strictEqual(after.themeConfig, before.themeConfig)
  assert.equal(after.conversationRevision, before.conversationRevision)
})

test('live state uses the existing persona and affinity migrations without creating another source of scores', () => {
  const before = usePersonaStore.getState()
  const incoming = snapshot()
  incoming.personas = incoming.personas.map((persona) => persona.id === 'nori' ? { ...persona, id: 'argnori', name: 'ARGNori', subtitle: 'LIVE2D COMPANION // ARG SIGNAL' } : persona)
  incoming.currentPersonaId = 'argnori'
  incoming.affinities = { argnori: 101.9, 'nyx-07': -5, seraphine: Number.NaN, 'the-hollow': Number.POSITIVE_INFINITY }
  before.applyLiveState(incoming)
  const restored = usePersonaStore.getState()
  assert.strictEqual(restored.personas, before.personas)
  assert.strictEqual(restored.currentPersona, before.currentPersona)
  assert.equal(restored.conversationRevision, before.conversationRevision)
  assert.deepEqual(restored.affinities, { nori: 100, 'nyx-07': 0, seraphine: 0, 'the-hollow': 0 })
  restored.applyLiveState({ ...snapshot(), affinityVersion: undefined, syncRate: 100, soulLink: 100 })
  assert.ok(Object.values(usePersonaStore.getState().affinities).every((value) => value === 0))
})

test('a live snapshot retains deduplication for completed replies archived under an inactive persona', () => {
  usePersonaStore.getState().completeReply('nori', 'before-reconnect', 'Completed once.', undefined, 1)
  usePersonaStore.getState().syncPersona('nyx-07')
  const incoming = snapshot()
  assert.equal(incoming.messages.some(({ turnId }) => turnId === 'before-reconnect'), false)
  incoming.messages.push({ ...remoteReply('after-reconnect'), personaId: 'nyx-07' })
  usePersonaStore.getState().applyLiveState(incoming)
  const state = usePersonaStore.getState()
  assert.equal(state.completedTurnIds.has('before-reconnect'), true)
  assert.equal(state.completedTurnIds.has('turn-after-reconnect'), true)
  state.syncPersona('nori')
  const returned = usePersonaStore.getState()
  returned.completeReply('nori', 'before-reconnect', 'Replayed old reply.', undefined, 1)
  assert.strictEqual(usePersonaStore.getState(), returned)
})

test('editing any old message field invalidates the conversation instead of disguising the replacement as an append', () => {
  const mutations: Partial<TerminalMessage>[] = [
    { id: 'changed-id' }, { sender: 'operator' }, { content: 'Edited earlier reply.' }, { time: '11:59' },
    { personaId: 'seraphine' }, { expression: '03_Angry' }, { motion: 'shake' }, { turnId: 'changed-turn' },
  ]
  for (const change of mutations) {
    const base = snapshot()
    base.messages = [remoteReply('original')]
    usePersonaStore.getState().replacePersistedState(base)
    const before = usePersonaStore.getState()
    const incoming = snapshot()
    incoming.messages[0] = { ...incoming.messages[0], ...change }
    incoming.messages.push(remoteReply('new'))
    const watched = watchReplies()
    try {
      before.applyLiveState(incoming)
      const after = usePersonaStore.getState()
      assert.equal(after.conversationRevision, before.conversationRevision + 1, JSON.stringify(change))
      assert.notStrictEqual(after.personas, before.personas)
      assert.strictEqual(after.messages, incoming.messages)
      assert.equal(watched.replies.length, 0, 'replaced history must remain silent')
    } finally { watched.unsubscribe() }
  }
})

test('truncation, replacement, role changes, and any persona configuration change use the reset path', () => {
  const changes: ((state: PersistedMemoryState) => void)[] = [
    (state) => { state.messages = [] },
    (state) => { state.messages = [remoteReply('replacement')] },
    (state) => { state.currentPersonaId = 'seraphine' },
    (state) => { state.personas[0].systemPrompt += '\nMy edited personality.' },
    (state) => { state.personas[0].avatarUrl = 'different-avatar.png' },
    (state) => { state.personas[0].theme = 'fantasy' },
    (state) => { state.personas[1].name = 'A renamed other role' },
    (state) => { state.personas.push({ ...state.personas[1], id: 'new-role' }) },
  ]
  for (const change of changes) {
    usePersonaStore.setState(initial, true)
    const before = usePersonaStore.getState()
    const incoming = snapshot()
    change(incoming)
    before.applyLiveState(incoming)
    const after = usePersonaStore.getState()
    assert.equal(after.conversationRevision, before.conversationRevision + 1)
    assert.notStrictEqual(after.personas, before.personas)
    assert.strictEqual(after.messages, incoming.messages)
  }
})

test('explicit import remains silent and invalidates the conversation even if its history happens to be a valid append', () => {
  const incoming = snapshot()
  incoming.messages.push(remoteReply('imported'))
  const before = usePersonaStore.getState()
  const watched = watchReplies()
  try {
    before.replacePersistedState(incoming)
    const after = usePersonaStore.getState()
    assert.equal(after.conversationRevision, before.conversationRevision + 1)
    assert.notStrictEqual(after.personas, before.personas)
    assert.equal(watched.replies.length, 0)
    assert.equal(after.completedTurnIds.has('turn-imported'), true)
  } finally { watched.unsubscribe() }
})
