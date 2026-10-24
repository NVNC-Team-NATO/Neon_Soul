import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { runAgentTask } from '../src/agent.ts'
import { saveIncompleteReply, stopPendingReplyForViewChange, type PendingReply } from '../src/pending-reply.ts'
import { usePersonaStore } from '../src/store/usePersonaStore.ts'

const initial = usePersonaStore.getInitialState()
const incompleteLabel = '[Incomplete reply]'
afterEach(() => usePersonaStore.setState(initial, true))

function pending(generatedContent = ''): PendingReply {
  const state = usePersonaStore.getState()
  return {
    aborter: new AbortController(),
    personaId: state.currentPersona.id,
    conversationRevision: state.conversationRevision,
    generatedContent,
  }
}

test('a view change synchronously snapshots generated continuation text once before the old request catches its abort', async () => {
  usePersonaStore.getState().addMessage('operator', 'Tell me a long story.')
  const before = usePersonaStore.getState()
  const request = pending()
  const active = { current: request as PendingReply | null }
  const partial = '[[expression:07_Smile]][[affinity:+1]][[motion:nod]]（她轻轻点头。）\n\n故事才刚刚开始。'
  let markGenerated!: () => void
  const generated = new Promise<void>((resolve) => { markGenerated = resolve })
  let rounds = 0
  const outcome = runAgentTask({
    prompt: 'Tell me a long story.',
    signal: request.aborter.signal,
    request: async () => {
      if (rounds++ === 0) return { content: partial, toolCalls: [], finishReason: 'length' }
      return new Promise((_, reject) => {
        request.aborter.signal.addEventListener('abort', () => reject(request.aborter.signal.reason), { once: true })
      })
    },
    runTool: async () => { assert.fail('No tools should run') },
    onWorking: () => {},
    onContent: (content) => { request.generatedContent = content; markGenerated() },
  }).then(
    () => { assert.fail('The view change must abort the unfinished continuation') },
    (error: unknown) => {
      // This is the same ownership check used by TerminalWindow's ordinary Stop/error catch.
      if (active.current === request) saveIncompleteReply(request, incompleteLabel)
      return error
    },
  )
  await generated
  const target = new EventTarget()
  const onViewChange = () => stopPendingReplyForViewChange(active, incompleteLabel)
  target.addEventListener('neon-soul-before-view-change', onViewChange)
  request.aborter.signal.addEventListener('abort', () => {
    assert.equal(active.current, null, 'the request must lose ownership before its abort handlers run')
  }, { once: true })
  target.dispatchEvent(new Event('neon-soul-before-view-change'))

  // App saves immediately after dispatch; this state must already contain the partial.
  const snapshot = usePersonaStore.getState()
  assert.equal(snapshot.messages.length, before.messages.length + 1)
  assert.equal(snapshot.messages.at(-1)?.content, `（她轻轻点头。）\n\n故事才刚刚开始。\n\n${incompleteLabel}`)
  assert.equal(snapshot.messages.at(-1)?.expression, '07_Smile')
  assert.equal(snapshot.messages.at(-1)?.personaId, 'nori')
  assert.equal(snapshot.messages.at(-1)?.motion, undefined)
  assert.equal(snapshot.messages.at(-1)?.turnId, undefined)
  assert.strictEqual(snapshot.affinities, before.affinities)
  assert.strictEqual(snapshot.completedTurnIds, before.completedTurnIds)
  target.dispatchEvent(new Event('neon-soul-before-view-change'))
  assert.strictEqual(usePersonaStore.getState(), snapshot)
  assert.equal((await outcome as DOMException).name, 'AbortError')
  assert.strictEqual(usePersonaStore.getState(), snapshot, 'a late catch must not append a second incomplete reply')
  target.removeEventListener('neon-soul-before-view-change', onViewChange)
})

test('changing view before usable text keeps the operator message without adding empty control-only replies', () => {
  for (const generatedContent of ['', '  ', '[[expression:07_Smile]][[affinity:+1]][[motion:nod]]']) {
    usePersonaStore.setState(initial, true)
    usePersonaStore.getState().addMessage('operator', 'Hello.')
    const before = usePersonaStore.getState()
    const request = pending(generatedContent)
    const active = { current: request as PendingReply | null }
    assert.equal(stopPendingReplyForViewChange(active, incompleteLabel), true)
    assert.equal(request.aborter.signal.aborted, true)
    assert.equal(active.current, null)
    assert.strictEqual(usePersonaStore.getState(), before)
    assert.equal(before.messages.at(-1)?.sender, 'operator')
    assert.equal(stopPendingReplyForViewChange(active, incompleteLabel), false)
  }
})

test('obsolete persona and imported-conversation drafts cannot contaminate the replacement history', () => {
  for (const invalidate of [
    () => usePersonaStore.getState().syncPersona('nyx-07', true),
    () => {
      const state = usePersonaStore.getState()
      state.replacePersistedState({
        personas: state.personas,
        currentPersonaId: state.currentPersona.id,
        messages: [{ id: 'imported', sender: 'operator', content: 'Imported conversation.', time: '10:00' }],
        systemLogs: state.systemLogs,
        affinityVersion: 1,
        affinities: state.affinities,
      })
    },
  ]) {
    usePersonaStore.setState(initial, true)
    const request = pending('[[affinity:+1]][[motion:shake]]Old conversation output.')
    const active = { current: request as PendingReply | null }
    invalidate()
    const replacement = usePersonaStore.getState()
    stopPendingReplyForViewChange(active, incompleteLabel)
    assert.equal(request.aborter.signal.aborted, true)
    assert.strictEqual(usePersonaStore.getState(), replacement)
  }
})

test('ordinary Stop still preserves a partial, while other personas never receive Nori expression or motion metadata', () => {
  usePersonaStore.getState().syncPersona('nyx-07', true)
  const before = usePersonaStore.getState()
  const request = pending('[[expression:03_Angry]][[motion:angry]][[affinity:+1]]Already generated text.')
  request.aborter.abort()
  saveIncompleteReply(request, incompleteLabel)
  const after = usePersonaStore.getState()
  assert.equal(after.messages.at(-1)?.content, `Already generated text.\n\n${incompleteLabel}`)
  assert.equal(after.messages.at(-1)?.personaId, 'nyx-07')
  assert.equal(after.messages.at(-1)?.expression, undefined)
  assert.equal(after.messages.at(-1)?.motion, undefined)
  assert.strictEqual(after.affinities, before.affinities)
  assert.strictEqual(after.completedTurnIds, before.completedTurnIds)
})

test('trailing affinity metadata stays hidden and awards nothing when a continuation is stopped or fails', async () => {
  for (const reason of ['stop', 'failure']) {
    usePersonaStore.setState(initial, true)
    const request = pending()
    const before = usePersonaStore.getState()
    let rounds = 0
    const task = runAgentTask({
      prompt: 'Continue a long reply.',
      signal: request.aborter.signal,
      request: async () => {
        if (rounds++ === 0) return {
          content: 'Already generated text.[[expression:07_Smile]][[motion:nod]][[affinity:+1]]',
          toolCalls: [], finishReason: 'length',
        }
        if (reason === 'stop') {
          request.aborter.abort()
          request.aborter.signal.throwIfAborted()
        }
        throw new Error('Provider unavailable.')
      },
      runTool: async () => { assert.fail('No local tools should execute') },
      onWorking: () => {},
      onContent: (content) => { request.generatedContent = content },
    })
    await assert.rejects(task, reason === 'stop' ? { name: 'AbortError' } : /Provider unavailable/)
    saveIncompleteReply(request, incompleteLabel)
    const after = usePersonaStore.getState()
    assert.equal(after.messages.at(-1)?.content, `Already generated text.\n\n${incompleteLabel}`)
    assert.equal(after.messages.at(-1)?.expression, '07_Smile')
    assert.equal(after.messages.at(-1)?.motion, undefined)
    assert.equal(after.messages.at(-1)?.turnId, undefined)
    assert.strictEqual(after.affinities, before.affinities)
    assert.strictEqual(after.completedTurnIds, before.completedTurnIds)
  }
})
