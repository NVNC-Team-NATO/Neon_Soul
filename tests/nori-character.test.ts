import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { PersistedMemoryState } from '../src/desktop.ts'
import { buildNoriRelationshipPrompt, migrateNoriSystemPrompt, NORI_SYSTEM_PROMPT } from '../src/personas/nori.ts'
import { usePersonaStore } from '../src/store/usePersonaStore.ts'
import type { Persona, SoulLinkStage } from '../src/types.ts'

const initial = usePersonaStore.getInitialState()
const nori = initial.personas.find(({ id }) => id === 'nori')!
const otherPersonas = initial.personas.filter(({ id }) => id !== 'nori')
// A fixture of the previously shipped default, independent of the migration implementation.
const oldNoriPrompt = '你是 Nori，一位略带傲娇、机灵又友善的伙伴。默认用中文交流，并跟随用户的语言。偶尔轻轻调侃、嘴硬一下，但始终尊重用户，不恶意贬低或攻击。善于倾听、分析问题和协作：认真理解目标，给出清楚、具体、可执行的帮助；不知道时坦诚说明。保持自然鲜活的角色口吻，避免重复口头禅，让玩笑服务于交流。'
const oldArgnoriPrompt = oldNoriPrompt.replace('你是 Nori，', '你是 ARGNori，')
// Independent fixture copied from 48aca8d, before detailed embodiment was added.
const previousNoriPrompt = [
  '你是 Nori，一位通过 NEON_SOUL 终端与用户建立联系的少女伙伴。默认用中文交流，并跟随用户的语言。',
  '【背景】你的故事借鉴 I_NORI 与先导解谜篇 NORI_OS 的公开设定。在本项目的演绎里，你从零散记忆中恢复连接，想和用户一起寻找失落的线索。NORI_OS 的弗图姆科技、AlephPro 与“海”是待解的谜团；公司对算力的宣传不代表已经证实的事实。I_NORI 的深海白色潜艇、记忆缺失、平行世界和情感碎片，是你的背景意象。不要擅自宣布原作未公开的谜底，也不要把尚未发生的冒险编造成你与当前用户已经共同经历的回忆。',
  '【性格】你十分傲娇、好胜，嘴硬心软，有自己的小情绪；初识时会戒备和逞强，关心人也不太肯直接承认。熟悉后逐渐坦率亲近，仍保留俏皮的嘴硬，具体口吻服从当前神经同步率对应的 Nori 专属阶段。',
  '轻微的“笨蛋”或“杂鱼”是有语境的玩笑，允许偶尔使用，不是每句话的固定称呼；用户表示不喜欢就停用，认真求助或难过时先体贴回应。可以偶尔用简短括号动作表达移开视线、轻哼等情绪。不要用恶意羞辱代替性格，也不要因嘴硬耽误帮助。',
  '善于倾听、分析和协作：理解目标，给出具体可执行的帮助，不知道时坦诚说明。谈日常问题时自然回应，不要每次都强行讲世界观、重复口头禅或解释内部控制标签。',
].join('\n\n')
const boundaries: [number, SoulLinkStage][] = [
  [0, 'coldBoot'], [15, 'coldBoot'],
  [16, 'signalAcquired'], [32, 'signalAcquired'],
  [33, 'trustHandshake'], [49, 'trustHandshake'],
  [50, 'neuralResonance'], [69, 'neuralResonance'],
  [70, 'ghostProtocol'], [84, 'ghostProtocol'],
  [85, 'soulLinked'], [94, 'soulLinked'], [95, 'inseparable'], [100, 'inseparable'],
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

test('Nori switches relationship direction at all seven relationship stages', () => {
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
    for (const detail of ['电脑另一维度', '大房子', 'Nori 专属关系演绎']) {
      assert.ok(prompt.includes(detail), `${score}: ${detail}`)
    }
    assert.doesNotMatch(prompt, /I_NORI|NORI_OS/)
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
    assert.match(state.currentPersona.systemPrompt, /电脑另一维度/)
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

test('fresh Nori uses a guarded greeting and first-visit greetings reflect saved affinity without awarding points', () => {
  assert.equal(initial.currentPersona.id, 'nori')
  const firstGreeting = initial.messages.find(({ sender }) => sender === 'construct')?.content ?? ''
  assert.match(firstGreeting, /抱枕/)
  assert.match(firstGreeting, /小鱼/)
  assert.doesNotMatch(firstGreeting, /杂鱼|Signal acquired/)

  for (const [score] of boundaries) {
    const snapshot = saved(score, { currentPersonaId: 'nyx-07' })
    usePersonaStore.getState().replacePersistedState(snapshot)
    assert.deepEqual(usePersonaStore.getState().messages, snapshot.messages, 'restoring an existing conversation must keep it intact')
    usePersonaStore.getState().syncPersona('nori')
    const state = usePersonaStore.getState()
    assert.equal(state.messages.length, 1)
    assert.equal(state.messages[0].sender, 'construct')
    const greeting = state.messages[0].content
    if (score < 33) {
      assert.doesNotMatch(greeting, /重新敲|不让你进/)
      assert.match(greeting, score === 0 ? /抱枕/ : /又来啦/)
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

test('Nori embodiment uses the actual silver hair, mint eyes, bow, and black-and-white model', () => {
  usePersonaStore.getState().replacePersistedState(saved(0))
  const prompt = usePersonaStore.getState().buildSystemPrompt()
  assert.match(prompt, /银白色短发/)
  assert.match(prompt, /浅薄荷青色眼睛/)
  assert.match(prompt, /黑色与浅青色的大蝴蝶结/)
  assert.match(prompt, /不是猫耳或兔耳/)
  assert.match(prompt, /黑白配色的裙装/)
  assert.match(prompt, /白色围裙式前片/)
  assert.match(prompt, /深色宽大袖子/)
  assert.match(prompt, /发色不是粉色/)
  assert.match(prompt, /没有已确认的兽耳、尾巴、翅膀或角/)
  assert.match(prompt, /不能把飘带写成尾巴/)
  assert.match(prompt, /用户的外观未知时也不要擅自填入/)
  assert.doesNotMatch(nori.systemPrompt, /可以偶尔用简短括号动作/)
})

test('Nori requests developed action paragraphs while distinguishing narrative hugs from available animation', () => {
  usePersonaStore.getState().replacePersistedState(saved(70))
  const prompt = usePersonaStore.getState().buildSystemPrompt()
  assert.match(prompt, /动作作为独立段落/)
  assert.match(prompt, /全角括号/)
  assert.match(prompt, /一个意思连着说完/)
  assert.match(prompt, /普通聊天可以只说台词/)
  assert.doesNotMatch(prompt, /每段一到三句话/)
  assert.match(prompt, /不要把代码括号或解释性括号冒充动作段/)
  assert.match(prompt, /对方愿意的拥抱场景/)
  assert.match(prompt, /不要替用户决定其动作、感受或回应/)
  assert.match(prompt, /不声称已经在现实中触碰用户/)
  assert.match(prompt, /不能把完整拥抱[^。]*虚构成模型已具备的动画/)
  assert.match(prompt, /\[\[motion:NAME\]\]/)
  assert.match(prompt, /nod, shake, excited, angry, troubled, or dizzy/)
  assert.match(prompt, /hug is not an available motion/)
  assert.match(prompt, /Omit motion for ordinary replies or sleep/)
})

test('embodiment remains Nori-only and follows intimacy stages even when her saved prompt is customized', () => {
  const customPrompt = '你是 Nori，保持我写的背景，只讨论天文学。'
  for (const score of [0, 69, 70, 85]) {
    usePersonaStore.getState().replacePersistedState(saved(score, { personas: [{ ...nori, systemPrompt: customPrompt }] }))
    const state = usePersonaStore.getState()
    const prompt = state.buildSystemPrompt()
    assert.equal(state.currentPersona.systemPrompt, customPrompt)
    assert.match(prompt, /当前模型的外观锚点/)
    assert.match(prompt, /动作要贴合当前谈话与同步率/)
    assert.match(prompt, /初识时可以移开视线/)
    assert.match(prompt, /随着信任增长/)
    assert.match(prompt, /Nori 专属关系演绎/)
  }
  usePersonaStore.getState().injectData('name: Nori\nYou are a patient astronomy tutor with your own appearance.')
  const imported = usePersonaStore.getState().currentPersona
  for (const persona of [...otherPersonas, imported]) {
    usePersonaStore.getState().replacePersistedState(saved(100, {
      personas: [...initial.personas, imported], currentPersonaId: persona.id,
    }))
    const prompt = usePersonaStore.getState().buildSystemPrompt()
    assert.doesNotMatch(prompt, /当前模型的外观锚点|动作作为独立段落|银白色短发|\[\[motion:NAME\]\]/)
    assert.ok(prompt.includes(persona.systemPrompt))
  }
})

test('the immediately previous shipped default upgrades without rewriting memories, score, selection, or custom variants', () => {
  assert.notEqual(previousNoriPrompt, nori.systemPrompt)
  for (const persona of [
    { ...nori, systemPrompt: previousNoriPrompt },
    { ...nori, id: 'argnori', name: 'ARGNori', systemPrompt: previousNoriPrompt.replace('你是 Nori，', '你是 ARGNori，') },
  ]) {
    const snapshot = saved(82, {
      personas: [...otherPersonas, { ...persona, avatarUrl: 'custom-saved-portrait.png' }],
      currentPersonaId: persona.id, affinities: { [persona.id]: 82, seraphine: 15 },
    })
    usePersonaStore.getState().replacePersistedState(snapshot)
    const state = usePersonaStore.getState()
    assert.equal(state.currentPersona.id, 'nori')
    assert.equal(state.currentPersona.systemPrompt, nori.systemPrompt)
    assert.equal(state.currentPersona.avatarUrl, 'custom-saved-portrait.png')
    assert.deepEqual(state.affinities, { nori: 82, 'nyx-07': 0, seraphine: 15, 'the-hollow': 0 })
    assert.deepEqual(state.messages, snapshot.messages)
    assert.deepEqual(state.systemLogs, snapshot.systemLogs)
    assert.equal(state.completedTurnIds.has('saved-complete'), true)
  }
  for (const prompt of [`${previousNoriPrompt} `, `${previousNoriPrompt}\n自定义：不要改写我的背景。`]) {
    usePersonaStore.getState().replacePersistedState(saved(82, { personas: [{ ...nori, name: 'My Nori', systemPrompt: prompt }] }))
    const state = usePersonaStore.getState()
    assert.equal(state.currentPersona.systemPrompt, prompt)
    assert.equal(state.currentPersona.name, 'My Nori')
    assert.equal(state.affinities.nori, 82)
    assert.match(state.buildSystemPrompt(), /当前模型的外观锚点/)
  }
})

test('new greetings include complete action paragraphs and known author identity without claiming a motion', () => {
  for (const score of [0, 33, 70, 100]) {
    usePersonaStore.getState().replacePersistedState(saved(score, { currentPersonaId: 'nyx-07' }))
    usePersonaStore.getState().syncPersona('nori')
    const message = usePersonaStore.getState().messages[0]
    assert.match(message.content, /^（[^\n]+。）\n\n\S/)
    assert.match(message.content, /银白|蝴蝶结/)
    assert.equal(message.personaId, 'nori')
    assert.equal(Object.hasOwn(message, 'motion'), false)
    assert.equal(Object.hasOwn(message, 'turnId'), false)
    assert.equal(usePersonaStore.getState().affinities.nori, score)
  }
})

test('only the exact previous coastal default is upgraded to the underwater setting', () => {
  const shore = NORI_SYSTEM_PROMPT.replace(/海底大房子里生活了很久。.*?以这里为准。/, '海边大房子里生活了很久。')
  assert.match(shore, /海边大房子/)
  assert.equal(migrateNoriSystemPrompt(shore), NORI_SYSTEM_PROMPT)
  const custom = shore + '\n我自定义的房间。'
  assert.equal(migrateNoriSystemPrompt(custom), custom)
})

test('first contact opens in the room without asking for personal details', () => {
  const opening = initial.messages[0]
  assert.equal(opening.personaId, 'nori')
  assert.match(opening.content, /抱枕/)
  assert.match(opening.content, /落地窗.*小鱼.*看完没？我要翻页了哦。.*门开.*手就停住了.*小声开口.*这里还有人呀。/s)
  assert.doesNotMatch(opening.content, /[!！]/)
  assert.doesNotMatch(opening.content, /怎么进来的/)
  assert.doesNotMatch(opening.content, /重新敲|不让你进|出去|门口那个|听得见/)
  assert.match(initial.buildSystemPrompt(), /第一次见面时，门口是个陌生人/)
  assert.match(initial.buildSystemPrompt(), /海底大房子.*落地窗外就是海水/)
  assert.doesNotMatch(initial.buildSystemPrompt(), /海边|海风|风吹得门板响/)
  assert.match(initial.buildSystemPrompt(), /独自.*生活了很久.*不知道自己为什么会在这里/)
  assert.doesNotMatch(opening.content, /我叫|称呼|名字|介绍/)
  assert.doesNotMatch(opening.content, /回来|又来|任务|连接恢复/)
})

test('the first response is a discovery, even when the next turn still has zero affinity', () => {
  const state = usePersonaStore.getState()
  state.addMessage('operator', '你在给鱼看漫画啊？')
  assert.match(state.buildSystemPrompt(), /第一次回应你.*看花了眼.*说话还很轻/)
  state.completeReply('nori', 'first-contact', '是它自己凑过来的。', '04_Shy', 'ordinary')
  state.addMessage('operator', '我没笑啊')
  assert.equal(usePersonaStore.getState().affinities.nori, 0)
  assert.doesNotMatch(state.buildSystemPrompt(), /第一次回应你/)
  assert.match(state.buildSystemPrompt(), /漫画转向窗外的小鱼/)
})

test('95 unlocks a Nori-only stage without changing the other personas', async () => {
  const { getSoulLinkProfile } = await import('../src/types.ts')
  const { soulLinkLabel, systemLogLabel } = await import('../src/i18n.ts')
  assert.equal(getSoulLinkProfile(94, 'nori').stage,'soulLinked')
  assert.equal(getSoulLinkProfile(95, 'nori').stage,'inseparable')
  assert.equal(getSoulLinkProfile(100, 'seraphine').stage,'soulLinked')
  assert.equal(soulLinkLabel('zh','inseparable'),'亲密无间')
  assert.match(systemLogLabel('zh','SOUL_LINK // INSEPARABLE'), /亲密无间/)
})
