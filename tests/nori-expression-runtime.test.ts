import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createStore } from 'zustand/vanilla'
import type { ExpressionSnapshot } from '../src/live2d/expression-manager.ts'
import { NoriExpressionRuntime } from '../src/live2d/nori-expression-runtime.ts'
import { usePersonaStore } from '../src/store/usePersonaStore.ts'
import type { TerminalMessage } from '../src/types.ts'

const initial = usePersonaStore.getInitialState()

function managed(t: TestContext, messages = initial.messages) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  const store = createStore<typeof initial>(() => ({ ...initial, messages }))
  let subscriptions = 0
  const observable = {
    subscribe(listener: Parameters<typeof store.subscribe>[0]) {
      subscriptions += 1
      const unsubscribe = store.subscribe(listener)
      return () => { subscriptions -= 1; unsubscribe() }
    },
  }
  const runtime = new NoriExpressionRuntime(observable, () => Date.now())
  t.after(() => runtime.dispose())
  let sequence = 0
  const append = (expression?: string, overrides: Partial<TerminalMessage> = {}) => {
    const message: TerminalMessage = {
      id: `reply-${++sequence}`, sender: 'construct', content: `Reply ${sequence}.`, time: '10:00',
      personaId: 'nori', expression, ...overrides,
    }
    store.setState({ messages: [...store.getState().messages, message] })
    return message
  }
  return { runtime, store, append, tick: (ms: number) => t.mock.timers.tick(ms), subscriptions: () => subscriptions }
}

test('a head mounted after a hidden-time reply inherits its expression without restarting the original idle deadline', (t) => {
  const history: TerminalMessage[] = [{ id: 'saved', sender: 'construct', content: 'Saved reply.', time: '09:00', personaId: 'nori', expression: 'Sleep' }]
  const { runtime, append, tick } = managed(t, history)
  assert.deepEqual(runtime.snapshot(), { expression: '00_Default', mode: 'automatic' }, 'saved history must not animate at runtime construction')
  append('03_Angry')
  tick(10_000)
  const headEvents: ExpressionSnapshot[] = []
  const unsubscribe = runtime.subscribe((snapshot) => headEvents.push(snapshot))
  assert.deepEqual(runtime.snapshot(), { expression: '03_Angry', mode: 'automatic' })
  assert.deepEqual(headEvents, [], 'subscribe is observational and does not replay a request')
  tick(2_999)
  assert.equal(runtime.snapshot().expression, '03_Angry')
  tick(1)
  assert.deepEqual(headEvents, [{ expression: '00_Default', mode: 'automatic' }])
  unsubscribe()
})

test('shared automatic timing coalesces reply bursts and duplicate transported history never renews the idle timer', (t) => {
  const { runtime, store, append, tick } = managed(t)
  const fullEvents: ExpressionSnapshot[] = []
  const headEvents: ExpressionSnapshot[] = []
  const unsubscribeFull = runtime.subscribe((snapshot) => fullEvents.push(snapshot))
  runtime.subscribe((snapshot) => headEvents.push(snapshot))
  append('07_Smile')
  tick(1_000)
  append('03_Angry')
  tick(1_000)
  append('04_Shy')
  tick(999)
  assert.deepEqual(fullEvents, [{ expression: '07_Smile', mode: 'automatic' }])
  tick(1)
  assert.deepEqual(fullEvents.at(-1), { expression: '04_Shy', mode: 'automatic' })
  unsubscribeFull()
  tick(11_999)
  store.setState({ messages: store.getState().messages.map((message) => ({ ...message })) })
  tick(1)
  assert.deepEqual(headEvents.at(-1), { expression: '00_Default', mode: 'automatic' })
  assert.equal(fullEvents.length, 2, 'unmounting one consumer must not reset or notify it through another consumer')
})

test('only newly appended authored Nori replies drive validated expressions, including a first reply after empty history', (t) => {
  const { runtime, store, append, tick } = managed(t, [])
  append('03_Angry', { personaId: 'argnori' })
  assert.equal(runtime.snapshot().expression, '03_Angry')
  tick(3_000)
  append('Sleep', { sender: 'operator' })
  append('Sleep', { personaId: 'nyx-07' })
  append('Sleep', { personaId: undefined })
  assert.equal(runtime.snapshot().expression, '03_Angry')
  const oldReply = store.getState().messages[0]
  append('Sleep', { id: oldReply.id })
  assert.equal(runtime.snapshot().expression, '03_Angry', 'an already seen message id is not a new reply')
  append('constructor')
  assert.deepEqual(runtime.snapshot(), { expression: '00_Default', mode: 'automatic' })
  append('07_Smile')
  tick(3_000)
  append(undefined)
  assert.equal(runtime.snapshot().expression, '00_Default', 'an ordinary reply without expression metadata requests the neutral face')
})

test('manual selections and head pats retain their priority while shared live replies keep the latest automatic expression', (t) => {
  const { runtime, append, tick } = managed(t)
  runtime.select('Sleep')
  append('03_Angry')
  runtime.headPat()
  tick(2_500)
  assert.deepEqual(runtime.snapshot(), { expression: 'Sleep', mode: 'manual' })
  runtime.select(null)
  assert.deepEqual(runtime.snapshot(), { expression: '03_Angry', mode: 'automatic' })
  runtime.headPat()
  tick(1_000)
  append('07_Smile')
  assert.deepEqual(runtime.snapshot(), { expression: '13_Happy', mode: 'head-pat' })
  tick(1_499)
  assert.equal(runtime.snapshot().mode, 'head-pat')
  tick(1)
  assert.deepEqual(runtime.snapshot(), { expression: '07_Smile', mode: 'automatic' })
  runtime.select('04_Shy')
  runtime.reset()
  tick(60_000)
  assert.deepEqual(runtime.snapshot(), { expression: '00_Default', mode: 'automatic' })
})

test('persona references, current role, and revision changes reset even when the messages array is unchanged', (t) => {
  const { runtime, store, append, tick } = managed(t)
  const changes = [
    () => store.setState({ personas: [...store.getState().personas] }),
    () => store.setState({ currentPersona: initial.personas[1] }),
    () => store.setState({ conversationRevision: store.getState().conversationRevision + 1 }),
  ]
  for (const change of changes) {
    runtime.select('Sleep')
    append('08_Tears')
    runtime.headPat()
    const messages = store.getState().messages
    change()
    assert.strictEqual(store.getState().messages, messages)
    assert.deepEqual(runtime.snapshot(), { expression: '00_Default', mode: 'automatic' })
    tick(60_000)
    assert.deepEqual(runtime.snapshot(), { expression: '00_Default', mode: 'automatic' }, 'queued expression or pat timers cannot survive a context reset')
  }
})

test('earlier content or metadata edits and truncated/replaced histories cannot masquerade as live reply appends', (t) => {
  const { runtime, store, append, tick } = managed(t)
  const changes: Partial<TerminalMessage>[] = [
    { id: 'edited-id' }, { content: 'Edited content.' }, { sender: 'operator' }, { time: '11:59' },
    { personaId: 'seraphine' }, { expression: '14_Surprised' }, { motion: 'shake' }, { turnId: 'edited-turn' },
  ]
  for (const [index, change] of changes.entries()) {
    append('03_Angry')
    const messages = store.getState().messages.map((message) => ({ ...message }))
    messages[0] = { ...initial.messages[0], ...change }
    messages.push({ id: `new-after-edit-${index}`, sender: 'construct', content: 'Must stay silent.', time: '12:00', personaId: 'nori', expression: '13_Happy' })
    store.setState({ messages })
    assert.deepEqual(runtime.snapshot(), { expression: '00_Default', mode: 'automatic' }, JSON.stringify(change))
    tick(60_000)
    assert.equal(runtime.snapshot().expression, '00_Default')
  }
  append('03_Angry')
  store.setState({ messages: store.getState().messages.slice(0, -1) })
  assert.equal(runtime.snapshot().expression, '00_Default')
  append('03_Angry')
  store.setState({ messages: [{ id: 'replacement', sender: 'construct', content: 'Imported replacement.', time: '12:30', personaId: 'nori', expression: 'Sleep' }] })
  assert.equal(runtime.snapshot().expression, '00_Default')
})

test('an explicit store import stays silent even when its saved history happens to append a valid Nori reply', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  const runtime = new NoriExpressionRuntime()
  t.after(() => { runtime.dispose(); usePersonaStore.setState(initial, true) })
  usePersonaStore.getState().addMessage('construct', 'Live reply.', '03_Angry')
  assert.equal(runtime.snapshot().expression, '03_Angry')
  const state = usePersonaStore.getState()
  state.replacePersistedState({
    personas: state.personas,
    currentPersonaId: 'nori',
    affinityVersion: 1,
    affinities: state.affinities,
    systemLogs: state.systemLogs,
    messages: [...state.messages, { id: 'imported-reply', sender: 'construct', content: 'Saved reply.', time: '11:00', personaId: 'nori', expression: 'Sleep' }],
  })
  assert.deepEqual(runtime.snapshot(), { expression: '00_Default', mode: 'automatic' })
  t.mock.timers.tick(60_000)
  assert.equal(runtime.snapshot().expression, '00_Default')
})

test('snapshots and separate listener arguments cannot mutate the shared expression state', (t) => {
  const { runtime, append } = managed(t)
  const events: ExpressionSnapshot[] = []
  runtime.subscribe((snapshot) => { snapshot.expression = 'Sleep' })
  runtime.subscribe((snapshot) => events.push(snapshot))
  append('03_Angry')
  const snapshot = runtime.snapshot()
  snapshot.expression = '07_Smile'
  assert.deepEqual(runtime.snapshot(), { expression: '03_Angry', mode: 'automatic' })
  assert.deepEqual(events, [{ expression: '03_Angry', mode: 'automatic' }])
})

test('dispose detaches the store and every consumer, cancels scheduled changes, and makes later interactions inert', (t) => {
  const { runtime, append, tick, subscriptions } = managed(t)
  const events: ExpressionSnapshot[] = []
  runtime.subscribe((snapshot) => events.push(snapshot))
  assert.equal(subscriptions(), 1)
  append('07_Smile')
  tick(1_000)
  append('03_Angry')
  runtime.dispose()
  runtime.dispose()
  assert.equal(subscriptions(), 0)
  const before = runtime.snapshot()
  const callbacks = events.length
  tick(60_000)
  append('04_Shy')
  runtime.select('Sleep')
  runtime.headPat()
  runtime.reset()
  runtime.subscribe(() => { assert.fail('Disposed runtimes must not retain new consumers') })()
  tick(60_000)
  assert.equal(events.length, callbacks)
  assert.deepEqual(runtime.snapshot(), before)
})
