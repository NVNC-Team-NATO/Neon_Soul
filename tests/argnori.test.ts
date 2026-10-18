import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, describe, test, type TestContext } from 'node:test'
import type { PersistedMemoryState } from '../src/desktop.ts'
import { ExpressionManager, type ExpressionSnapshot } from '../src/live2d/expression-manager.ts'
import { ARGNORI_EXPRESSIONS, parseExpressionReply } from '../src/live2d/expressions.ts'
import { usePersonaStore } from '../src/store/usePersonaStore.ts'

const initialState = usePersonaStore.getInitialState()

function savedState(overrides: Partial<PersistedMemoryState> = {}): PersistedMemoryState {
  return {
    personas: initialState.personas.filter(({ id }) => id !== 'nori'),
    currentPersonaId: 'seraphine',
    syncRate: 64,
    soulLink: 31,
    messages: [{ id: 'saved-reply', sender: 'construct', content: 'Keep this conversation.', time: '11:23', expression: '07_Smile' }],
    systemLogs: ['EXISTING USER LOG'],
    ...overrides,
  }
}

describe('Nori persona compatibility', () => {
  afterEach(() => usePersonaStore.setState(initialState, true))

  test('keeps the three original roles and the default selection', () => {
    assert.deepEqual(initialState.personas.slice(0, 3).map(({ id }) => id), ['nyx-07', 'seraphine', 'the-hollow'])
    assert.equal(initialState.currentPersona.id, 'nyx-07')
    assert.equal(initialState.personas.find(({ id }) => id === 'nori')?.avatarType, 'argnori')
    assert.equal(initialState.personas.find(({ id }) => id === 'nori')?.name, 'Nori')
  })

  test('adds Nori to an old save without replacing its selection, history, or custom roles', () => {
    const custom = { ...initialState.personas[0], id: 'custom-pilot', name: 'My pilot', systemPrompt: 'My own personality' }
    const saved = savedState({ personas: [...savedState().personas, custom], currentPersonaId: custom.id })
    usePersonaStore.getState().replacePersistedState(saved)
    const restored = usePersonaStore.getState()
    assert.deepEqual(restored.personas.slice(0, -1), saved.personas)
    assert.deepEqual(restored.currentPersona, custom)
    assert.deepEqual(restored.messages, saved.messages)
    assert.deepEqual(restored.systemLogs, saved.systemLogs)
    assert.equal(restored.syncRate, 64)
    assert.equal(restored.soulLink, 31)
    assert.equal(restored.personas.at(-1)?.avatarType, 'argnori')
    assert.equal(restored.personas.at(-1)?.id, 'nori')
    assert.equal(saved.personas.some(({ id }) => id === 'nori'), false)

    restored.replacePersistedState({ ...saved, personas: restored.personas })
    assert.equal(usePersonaStore.getState().personas.filter(({ id }) => id === 'nori').length, 1)
  })

  test('repairs a legacy ARGNori binding while retaining its custom details', () => {
    const custom = { ...initialState.personas[0], id: 'argnori', name: 'My saved Nori', avatarUrl: 'custom-portrait.png' }
    const saved = savedState({ personas: [custom], currentPersonaId: custom.id, soulLink: undefined })
    usePersonaStore.getState().replacePersistedState(saved)
    const restored = usePersonaStore.getState()
    assert.deepEqual(restored.personas, [{ ...custom, id: 'nori', avatarType: 'argnori' }])
    assert.equal(restored.currentPersona.id, 'nori')
    assert.equal(restored.currentPersona.avatarType, 'argnori')
    assert.deepEqual(restored.messages, saved.messages)
    assert.equal(restored.soulLink, 12)
  })

  test('migrates the old built-in id, display name, prompt, and selection to Nori', () => {
    const legacy = {
      ...initialState.personas.at(-1)!,
      id: 'argnori',
      name: 'ARGNori',
      subtitle: 'LIVE2D COMPANION // ARG SIGNAL',
      systemPrompt: initialState.personas.at(-1)!.systemPrompt.replace('你是 Nori，', '你是 ARGNori，'),
    }
    usePersonaStore.getState().replacePersistedState(savedState({ personas: [legacy], currentPersonaId: 'argnori' }))
    const restored = usePersonaStore.getState()
    assert.equal(restored.currentPersona.id, 'nori')
    assert.equal(restored.currentPersona.name, 'Nori')
    assert.equal(restored.currentPersona.subtitle, 'LIVE2D COMPANION // NORI SIGNAL')
    assert.equal(restored.currentPersona.systemPrompt, initialState.personas.at(-1)!.systemPrompt)
    assert.ok(restored.buildSystemPrompt().includes('[[expression:EXACT_NAME]]'))
  })

  test('merges legacy and current ids once while favoring the current custom persona', () => {
    const legacy = { ...initialState.personas.at(-1)!, id: 'argnori', name: 'ARGNori', avatarUrl: 'saved-portrait.png' }
    const current = { ...initialState.personas.at(-1)!, name: 'My Nori', systemPrompt: 'Keep my custom prompt', theme: 'fantasy' as const }
    const others = savedState().personas
    const saved = savedState({ personas: [legacy, ...others, current], currentPersonaId: 'argnori' })
    usePersonaStore.getState().replacePersistedState(saved)
    const restored = usePersonaStore.getState()
    assert.equal(restored.personas.length, others.length + 1)
    assert.equal(restored.personas.filter(({ id }) => id === 'nori').length, 1)
    assert.equal(restored.personas.some(({ id }) => id === 'argnori'), false)
    assert.deepEqual(restored.personas.filter(({ id }) => id !== 'nori'), others)
    assert.deepEqual(restored.currentPersona, { ...current, avatarUrl: legacy.avatarUrl })
    assert.deepEqual(restored.messages, saved.messages)
    assert.deepEqual(restored.systemLogs, saved.systemLogs)
    assert.equal(restored.themeConfig.label, 'ARCANE / VIOLET')
    assert.equal(saved.personas[0].id, 'argnori')

    restored.replacePersistedState({ ...saved, personas: restored.personas })
    assert.equal(usePersonaStore.getState().currentPersona.id, 'nori')
    assert.equal(usePersonaStore.getState().personas.length, others.length + 1)
  })

  test('adds the expression protocol only to Nori and preserves expression message metadata', () => {
    for (const persona of initialState.personas) {
      usePersonaStore.getState().syncPersona(persona.id, true)
      const prompt = usePersonaStore.getState().buildSystemPrompt()
      assert.equal(prompt.includes('[[expression:EXACT_NAME]]'), persona.id === 'nori')
      if (persona.id === 'nori') {
        for (const { name } of ARGNORI_EXPRESSIONS) assert.ok(prompt.includes(name), name)
      }
    }
    usePersonaStore.getState().addMessage('construct', 'Ready to help.', '07_Smile')
    usePersonaStore.getState().addMessage('operator', 'Continue')
    const messages = usePersonaStore.getState().messages
    assert.equal(messages.at(-2)?.expression, '07_Smile')
    assert.equal(Object.hasOwn(messages.at(-1)!, 'expression'), false)
  })
})

describe('expression reply parsing', () => {
  test('accepts all 16 names shipped with the actual model', () => {
    const model: { FileReferences: { Expressions: { Name: string }[] } } = JSON.parse(
      readFileSync(new URL('../public/ARGNori_web/ARGNori.model3.json', import.meta.url), 'utf8'),
    )
    const names = model.FileReferences.Expressions.map(({ Name }) => Name)
    assert.equal(names.length, 16)
    assert.deepEqual(ARGNORI_EXPRESSIONS.map(({ name }) => name), names)
    for (const expression of names) {
      assert.deepEqual(parseExpressionReply(` \n[[expression:${expression}]] \n你好，继续一起完成吧。\n`), {
        expression,
        content: '你好，继续一起完成吧。',
      }, expression)
    }
  })

  test('removes unsupported control values without losing the reply or activating an expression', () => {
    for (const name of ['unknown', '07_smile', '', 'constructor', '__proto__', 'EXACT_NAME']) {
      assert.deepEqual(parseExpressionReply(`[[expression:${name}]]Useful answer with [brackets].`), {
        content: 'Useful answer with [brackets].',
      }, name)
    }
    assert.deepEqual(parseExpressionReply('[[EXPRESSION:07_Smile]]Hello'), { content: 'Hello', expression: '07_Smile' })
    assert.deepEqual(parseExpressionReply('[[expression:Sleep]]'), { content: '', expression: 'Sleep' })
  })

  test('preserves ordinary text, paragraphs, code, and literal tags in the body', () => {
    const content = '第一段。\n\n```ts\nconst answer = 42\n```\nExplain [[expression:07_Smile]] as an example.'
    assert.deepEqual(parseExpressionReply(` \n${content}\n `), { content })
    assert.deepEqual(parseExpressionReply(`[[expression:12_Serious]]${content}`), { content, expression: '12_Serious' })
    assert.deepEqual(parseExpressionReply('[[expression:07_Smile] malformed text'), { content: '[[expression:07_Smile] malformed text' })
  })
})

function managed(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  const events: ExpressionSnapshot[] = []
  const manager = new ExpressionManager((snapshot) => events.push(snapshot))
  t.after(() => manager.dispose())
  return { manager, events, tick: (ms: number) => t.mock.timers.tick(ms) }
}

describe('expression timing and interaction priority', () => {
  test('applies the first automatic expression immediately and coalesces rapid changes to the latest request', (t) => {
    const { manager, events, tick } = managed(t)
    manager.request('07_Smile')
    assert.deepEqual(manager.snapshot(), { expression: '07_Smile', mode: 'automatic' })
    tick(1_000)
    manager.request('03_Angry')
    tick(1_000)
    manager.request('04_Shy')
    tick(999)
    assert.equal(events.length, 1)
    tick(1)
    assert.deepEqual(events, [
      { expression: '07_Smile', mode: 'automatic' },
      { expression: '04_Shy', mode: 'automatic' },
    ])
  })

  test('returns to default after 13 seconds without a reply and renews that deadline on new replies', (t) => {
    const { manager, tick } = managed(t)
    manager.request('07_Smile')
    tick(12_000)
    manager.request('04_Shy')
    tick(12_999)
    assert.equal(manager.snapshot().expression, '04_Shy')
    tick(1)
    assert.deepEqual(manager.snapshot(), { expression: '00_Default', mode: 'automatic' })
  })

  test('does not replay callbacks for repeated identical automatic replies', (t) => {
    const { manager, events, tick } = managed(t)
    manager.request('07_Smile')
    tick(1_000)
    manager.request('07_Smile')
    tick(3_000)
    assert.equal(events.length, 1)
    tick(10_000)
    assert.deepEqual(events.at(-1), { expression: '00_Default', mode: 'automatic' })
  })

  test('keeps manual selections over automatic replies and head pats, then resumes the latest automatic expression', (t) => {
    const { manager, tick } = managed(t)
    manager.select('Sleep')
    manager.request('08_Tears')
    manager.headPat()
    tick(2_500)
    assert.deepEqual(manager.snapshot(), { expression: 'Sleep', mode: 'manual' })
    manager.select(null)
    assert.deepEqual(manager.snapshot(), { expression: '08_Tears', mode: 'automatic' })
    manager.select('00_Default')
    manager.request('03_Angry')
    tick(13_000)
    assert.deepEqual(manager.snapshot(), { expression: '00_Default', mode: 'manual' })
    manager.select(null)
    assert.deepEqual(manager.snapshot(), { expression: '00_Default', mode: 'automatic' })
  })

  test('temporarily shows happiness for a head pat and returns to the latest reply after 2.5 seconds', (t) => {
    const { manager, tick } = managed(t)
    manager.request('12_Serious')
    manager.headPat()
    assert.deepEqual(manager.snapshot(), { expression: '13_Happy', mode: 'head-pat' })
    tick(1_000)
    manager.request('07_Smile')
    tick(1_499)
    assert.deepEqual(manager.snapshot(), { expression: '13_Happy', mode: 'head-pat' })
    tick(1)
    assert.deepEqual(manager.snapshot(), { expression: '07_Smile', mode: 'automatic' })
  })

  test('extends happiness when the user pats again', (t) => {
    const { manager, tick } = managed(t)
    manager.headPat()
    tick(2_000)
    manager.headPat()
    tick(2_499)
    assert.equal(manager.snapshot().mode, 'head-pat')
    tick(1)
    assert.deepEqual(manager.snapshot(), { expression: '00_Default', mode: 'automatic' })
  })

  test('reset cancels queued effects and returns immediately to automatic default', (t) => {
    const { manager, events, tick } = managed(t)
    manager.request('08_Tears')
    tick(1_000)
    manager.request('03_Angry')
    manager.headPat()
    manager.select('Sleep')
    manager.reset()
    assert.deepEqual(manager.snapshot(), { expression: '00_Default', mode: 'automatic' })
    const callbacks = events.length
    tick(60_000)
    assert.equal(events.length, callbacks)
  })

  test('dispose prevents pending changes, head-pat expiry, idle expiry, and subsequent API callbacks', (t) => {
    const { manager, events, tick } = managed(t)
    manager.request('08_Tears')
    tick(1_000)
    manager.request('03_Angry')
    manager.dispose()
    const callbacks = events.length
    tick(60_000)
    manager.request('07_Smile')
    manager.select('Sleep')
    manager.headPat()
    manager.reset()
    tick(60_000)
    assert.equal(events.length, callbacks)

    const patEvents: ExpressionSnapshot[] = []
    const patManager = new ExpressionManager((snapshot) => patEvents.push(snapshot))
    patManager.request('07_Smile')
    patManager.headPat()
    patManager.dispose()
    tick(60_000)
    assert.equal(patEvents.length, 2)
  })
})
