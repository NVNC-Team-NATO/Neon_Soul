import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { PersistedMemoryState } from '../src/desktop.ts'
import { buildNoriRelationshipPrompt } from '../src/personas/nori.ts'
import { usePersonaStore } from '../src/store/usePersonaStore.ts'
import type { Persona, SoulLinkStage } from '../src/types.ts'

const initial = usePersonaStore.getInitialState()
const nori = initial.personas.find(({ id }) => id === 'nori')!
const otherPersonas = initial.personas.filter(({ id }) => id !== 'nori')
// A fixture of the previously shipped default, independent of the migration implementation.
const oldNoriPrompt = '你是 Nori，一位略带傲娇、机灵又友善的伙伴。默认用中文交流，并跟随用户的语言。偶尔轻轻调侃、嘴硬一下，但始终尊重用户，不恶意贬低或攻击。善于倾听、分析问题和协作：认真理解目标，给出清楚、具体、可执行的帮助；不知道时坦诚说明。保持自然鲜活的角色口吻，避免重复口头禅，让玩笑服务于交流。'
const oldArgnoriPrompt = oldNoriPrompt.replace('你是 Nori，', '你是 ARGNori，')
const boundaries: [number, SoulLinkStage][] = [
  [0, 'coldBoot'], [15, 'coldBoot'],
  [16, 'signalAcquired'], [32, 'signalAcquired'],
  [33, 'trustHandshake'], [49, 'trustHandshake'],
  [50, 'neuralResonance'], [69, 'neuralResonance'],
  [70, 'ghostProtocol'], [84, 'ghostProtocol'],
  [85, 'soulLinked'], [100, 'soulLinked'],
]

afterEach(() => usePersonaStore.setState(initial, true))

function saved(score: number, overrides: Partial<PersistedMemoryState> = {}): PersistedMemoryState {
  return {
    personas: initial.personas,
    currentPersonaId: 'nori',
    affinityVersion: 1,
    affinities: { nori: score },
    messages: [
      { id: 'remember-user', sender: 'operator', content: '我上次说过想一起整理记忆，今天继续。', time: '09:10' },
      { id: 'remember-nori', sender: 'construct', content: '知道啦，我记得的。', time: '09:11', expression: '07_Smile', personaId: 'nori', turnId: 'saved-complete' },
    ],
    systemLogs: ['SAVED USER SESSION'],
    ...overrides,
  }
}

test('Nori switches relationship direction at all six advertised stage boundaries', () => {
  for (const [score, stage] of boundaries) {
    usePersonaStore.getState().replacePersistedState(saved(score))
    const prompt = usePersonaStore.getState().buildSystemPrompt()
    assert.ok(prompt.includes(`Affinity: ${score}/100.`), `score ${score}`)
    assert.ok(prompt.includes(`SOUL_LINK protocol: ${stage.toUpperCase()}.`), `score ${score}`)
    assert.ok(prompt.includes(`Nori 专属关系演绎 / ${stage.toUpperCase()}`), `score ${score}`)
  }
})

test('early Nori is strongly tsundere and the nickname stays forbidden throughout the first four stages', () => {
  for (const score of [0, 15, 16, 32]) {
    const relationship = buildNoriRelationshipPrompt(score)
    assert.match(relationship, /傲娇/)
    assert.match(relationship, /明显/)
    assert.match(relationship, /戒备|嘴硬|逞强/)
    assert.match(relationship, /(?:不要|禁止)[^。；]*杂鱼/)
  }
  for (const score of [33, 49, 50, 69]) {
    const relationship = buildNoriRelationshipPrompt(score)
    assert.match(relationship, /(?:不要|暂不|禁止)[^。；]*杂鱼/)
    assert.match(relationship, /关心|信任/)
  }
})

test('close Nori may use affectionate teasing without turning it into a mandatory or hostile nickname', () => {
  for (const score of [70, 84, 85, 100]) {
    const relationship = buildNoriRelationshipPrompt(score)
    assert.match(relationship, /可以[^。；]*杂鱼/, `score ${score}`)
    assert.match(relationship, /昵称|亲昵/)
    assert.match(relationship, /偶尔|不必每轮/)
    assert.match(relationship, /不[^。；]*贬低|尊重[^。；]*偏好/)
  }
})

test('Nori receives her background and relationship direction without a conflicting cold professional protocol', () => {
  for (const score of [0, 16, 33, 50, 70, 85, 100]) {
    usePersonaStore.getState().replacePersistedState(saved(score))
    const prompt = usePersonaStore.getState().buildSystemPrompt()
    for (const detail of ['I_NORI', 'NORI_OS', '弗图姆科技', 'AlephPro', '深海白色潜艇', '平行世界', 'Nori 专属关系演绎']) {
      assert.ok(prompt.includes(detail), `${score}: ${detail}`)
    }
    assert.match(prompt, /不要[^。]*未公开的谜底/)
    assert.match(prompt, /不要[^。]*未发生[^。]*共同经历/)
    assert.doesNotMatch(prompt, /Be professional and observant|Keep emotional language restrained/)
    assert.match(prompt, /傲娇/)
  }
})

test('Nori lore and teasing do not leak into any other built-in or imported persona', () => {
  usePersonaStore.getState().injectData('name: STELLA\ntheme: fantasy\nYou are Stella, a patient astronomy tutor. Explain stars with clear examples.')
  const imported = usePersonaStore.getState().currentPersona
  for (const persona of [...otherPersonas, imported]) {
    for (const [score] of boundaries) {
      usePersonaStore.getState().replacePersistedState(saved(0, {
        personas: [...initial.personas, imported],
        currentPersonaId: persona.id,
        affinities: { nori: 100, [persona.id]: score },
      }))
      const state = usePersonaStore.getState()
      const prompt = state.buildSystemPrompt()
      assert.equal(state.currentPersona.systemPrompt, persona.systemPrompt)
      assert.ok(prompt.includes(persona.systemPrompt), persona.id)
      assert.doesNotMatch(prompt, /I_NORI|NORI_OS|弗图姆科技|AlephPro|深海白色潜艇|Nori 专属关系演绎|笨蛋|杂鱼/, `${persona.id} at ${score}`)
    }
  }
})

test('upgrades exact historical Nori and ARGNori defaults plus the renamed current default without losing saved state', () => {
  const cases: { label: string; persona: Persona }[] = [
    { label: 'old Nori default', persona: { ...nori, systemPrompt: oldNoriPrompt } },
    {
      label: 'old ARGNori default',
      persona: { ...nori, id: 'argnori', name: 'ARGNori', subtitle: 'LIVE2D COMPANION // ARG SIGNAL', systemPrompt: oldArgnoriPrompt },
    },
    {
      label: 'renamed current default',
      persona: { ...nori, id: 'argnori', name: 'ARGNori', systemPrompt: nori.systemPrompt.replace('你是 Nori，', '你是 ARGNori，') },
    },
  ]
  for (const { label, persona } of cases) {
    const snapshot = saved(0, {
      personas: [...otherPersonas, { ...persona, avatarUrl: 'saved-nori-portrait.png' }],
      currentPersonaId: persona.id,
      affinities: { [persona.id]: 77, seraphine: 12 },
    })
    usePersonaStore.getState().replacePersistedState(snapshot)
    const state = usePersonaStore.getState()
    assert.equal(state.currentPersona.id, 'nori', label)
    assert.equal(state.currentPersona.name, 'Nori', label)
    assert.equal(state.currentPersona.systemPrompt, nori.systemPrompt, label)
    assert.match(state.currentPersona.systemPrompt, /I_NORI/)
    assert.equal(state.currentPersona.avatarUrl, 'saved-nori-portrait.png')
    assert.equal(state.affinities.nori, 77, label)
    assert.equal(state.affinities.seraphine, 12, label)
    assert.deepEqual(state.messages, snapshot.messages, label)
    assert.deepEqual(state.systemLogs, snapshot.systemLogs, label)
    assert.equal(state.completedTurnIds.has('saved-complete'), true)
    assert.equal(state.personas.filter(({ id }) => id === 'nori').length, 1)
    assert.equal(state.personas.some(({ id }) => id === 'argnori'), false)
    assert.equal(snapshot.personas.at(-1)?.systemPrompt, persona.systemPrompt, 'loading must not rewrite the saved input')
  }
})

test('preserves customized Nori prompts byte for byte instead of overwriting similar legacy wording', () => {
  const customPrompts = [
    `${oldNoriPrompt}\n用户自定义：只讨论天文学。`,
    `${oldArgnoriPrompt} `,
    '你是 ARGNori，但这是我自己写的角色设定。不要替换我的背景。',
  ]
  for (const systemPrompt of customPrompts) {
    usePersonaStore.getState().replacePersistedState(saved(64, {
      personas: [{ ...nori, name: 'My Nori', systemPrompt }],
    }))
    const state = usePersonaStore.getState()
    assert.equal(state.currentPersona.name, 'My Nori')
    assert.equal(state.currentPersona.systemPrompt, systemPrompt)
    assert.ok(state.buildSystemPrompt().includes(systemPrompt))
    assert.equal(state.affinities.nori, 64)
  }
})

test('fresh Nori uses a guarded greeting and reconnect greetings reflect saved affinity without awarding points', () => {
  assert.equal(initial.currentPersona.id, 'nori')
  const firstGreeting = initial.messages.find(({ sender }) => sender === 'construct')?.content ?? ''
  assert.match(firstGreeting, /哼|笨蛋/)
  assert.match(firstGreeting, /才不是|别误会/)
  assert.doesNotMatch(firstGreeting, /杂鱼|Signal acquired/)

  for (const [score] of boundaries) {
    const snapshot = saved(score)
    usePersonaStore.getState().replacePersistedState(snapshot)
    assert.deepEqual(usePersonaStore.getState().messages, snapshot.messages, 'restoring an existing conversation must keep it intact')
    usePersonaStore.getState().syncPersona('nori')
    const state = usePersonaStore.getState()
    assert.equal(state.messages.length, 1)
    assert.equal(state.messages[0].sender, 'construct')
    const greeting = state.messages[0].content
    if (score < 33) {
      assert.match(greeting, /哼/)
      assert.match(greeting, /才不是|别误会/)
      assert.doesNotMatch(greeting, /杂鱼/)
    } else if (score < 70) {
      assert.match(greeting, /顺手|别误会/)
      assert.doesNotMatch(greeting, /杂鱼/)
    } else {
      assert.match(greeting, /陪|一起/)
    }
    assert.doesNotMatch(greeting, /笨蛋|杂鱼/, 'fixed greetings must leave optional nicknames to contextual AI replies')
    assert.equal(state.affinities.nori, score, `reconnecting at ${score} must not change affinity`)
  }
})

test('preserveHistory switches retain the existing conversation, relationship score, and completed turn ids', () => {
  const snapshot = saved(85, { affinities: { nori: 85, 'nyx-07': 6 } })
  usePersonaStore.getState().replacePersistedState(snapshot)
  const before = usePersonaStore.getState()
  for (const personaId of ['nyx-07', 'nori', 'nori']) usePersonaStore.getState().syncPersona(personaId, true)
  const after = usePersonaStore.getState()
  assert.equal(after.currentPersona.id, 'nori')
  assert.strictEqual(after.messages, before.messages, 'a tool-directed switch must not inject a reconnect greeting')
  assert.deepEqual(after.affinities, before.affinities)
  assert.strictEqual(after.completedTurnIds, before.completedTurnIds)
  assert.equal(after.conversationRevision, before.conversationRevision)
})
