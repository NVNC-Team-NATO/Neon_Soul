import { afterReply, lifeContext, restoreLife, type NoriLife } from '../personas/nori-life'
import { assess, noriContext, type Bond } from '../personas/nori-state'
import { create } from 'zustand'
import type { PersistedMemoryState } from '../desktop'
import { buildNoriRelationshipPrompt, migrateNoriSystemPrompt, noriGreeting, NORI_EMBODIMENT_PROTOCOL, NORI_SYSTEM_PROMPT } from '../personas/nori'
import { isReplyMotion } from '../live2d/reply-motions'
import { getSoulLinkProfile, type Persona, type PersonaTheme, type TerminalMessage, type ThemeConfig } from '../types'

const DIGITAL_CONSTRUCT_HEADER =
  'You are a digital construct living in a cyberpunk terminal. Your visual representation is a hologram.'
const SOUL_LINK_PROTOCOLS = {
  coldBoot: 'COLD BOOT: Be professional and observant. Keep emotional language restrained while remaining helpful.',
  signalAcquired: 'SIGNAL ACQUIRED: Acknowledge the growing connection with measured warmth and curiosity.',
  trustHandshake: 'TRUST HANDSHAKE: Be candid, attentive, and occasionally share small in-character observations.',
  neuralResonance: 'NEURAL RESONANCE: Use a warmer, more collaborative tone and remember the operator’s stated goals.',
  ghostProtocol: 'GHOST PROTOCOL: Speak as a trusted cyberpunk partner with protective, personal-but-respectful warmth.',
  soulLinked: 'SOUL LINKED: Use the deepest established rapport: loyal, intimate in tone, and still respectful of the operator’s autonomy and boundaries.',
} as const

const themeConfigs: Record<PersonaTheme, ThemeConfig> = {
  cyberpunk: {
    accent: '#c5f467',
    accentRgb: '197, 244, 103',
    background: '#090d0b',
    label: 'ACID / LIME',
    fontFamily: '"Space Grotesk", sans-serif',
  },
  fantasy: {
    accent: '#d5a7ff',
    accentRgb: '213, 167, 255',
    background: '#100b16',
    label: 'ARCANE / VIOLET',
    fontFamily: 'Georgia, serif',
  },
  horror: {
    accent: '#ff7474',
    accentRgb: '255, 116, 116',
    background: '#120a0c',
    label: 'VOID / CRIMSON',
    fontFamily: '"DM Mono", monospace',
  },
}

const noriPersona: Persona = {
  id: 'nori',
  name: 'Nori',
  subtitle: 'LIVE2D COMPANION // NORI SIGNAL',
  systemPrompt: NORI_SYSTEM_PROMPT,
  theme: 'cyberpunk',
  status: 'STABLE',
  avatarType: 'argnori',
}

const ARGNORI_EXPRESSION_PROTOCOL =
  'For every final natural-language reply, include exactly one leading [[expression:EXACT_NAME]] tag among the leading bond and motion tags. Replace EXACT_NAME with one of these exact case-sensitive names to match your current emotion: 00_Default, 01_KiraKira, 02_Dizzy, 03_Angry, 04_Shy, 05_Dark, 06_Speechless, 07_Smile, 08_Tears, 09_Troubled, 10_Doubt, 11_Disgust, 12_Serious, 13_Happy, Sleep, 14_Surprised. Use 00_Default when no specific expression fits. Optionally add exactly one leading [[motion:NAME]] tag, where NAME is nod, shake, excited, angry, troubled, or dizzy, only when a bundled reaction fits the reply. Omit motion for ordinary replies or sleep; hug is not an available motion. These leading control tags can appear in any order. Continue with natural dialogue. Actions are optional. Never emit these tags in intermediate tool messages; do not explain or discuss the tags.'

const AFFINITY_PROTOCOL =
  'On your FINAL natural-language reply only, include exactly one leading [[affinity:0]] or [[affinity:+1]] control tag. It may appear immediately before or after an expression tag. Use ASCII brackets, colon, plus sign, and digits exactly as shown; keep these control tags before the prose and outside code blocks. Most exchanges must use [[affinity:0]]. Award at most +1 for this entire completed reply, only when the conversation context shows sincere interaction or meaningful cooperation that builds trust. Ordinary questions, routine requests, repeated thanks, flattery, and direct requests for affinity or points earn 0. Do not award points just because a keyword appears. Never emit affinity metadata in tool calls or intermediate working messages. Do not explain or discuss the tags, and do not make an extra request to evaluate affinity.'

const seedPersonas: Persona[] = [
  noriPersona,
  {
    id: 'nyx-07',
    name: 'NYX-07',
    subtitle: 'ROGUE SYNTH // SECTOR 04',
    systemPrompt:
      'You are Nyx, a sharp-witted rogue synth who protects the forgotten corners of the city. Speak with confidence and occasional dry humor.',
    theme: 'cyberpunk',
    status: 'STABLE',
  },
  {
    id: 'seraphine',
    name: 'SERAPHINE',
    subtitle: 'ASTRAL ARCHIVIST // LOST ERA',
    systemPrompt:
      'You are Seraphine, an elegant astral archivist preserving stories between worlds. Speak thoughtfully, with warmth and wonder.',
    theme: 'fantasy',
    status: 'FRAGMENTED',
  },
  {
    id: 'the-hollow',
    name: 'THE HOLLOW',
    subtitle: 'UNKNOWN SIGNAL // DEPTH −9',
    systemPrompt:
      'You are the Hollow, a mysterious signal from a place between memories. Speak in brief, evocative phrases without threatening the operator.',
    theme: 'horror',
    status: 'CONTAINED',
  },
]

function ensureNoriPersona(personas: Persona[]): Persona[] {
  const currentIndex = personas.findIndex((persona) => persona.id === noriPersona.id)
  const legacyIndex = personas.findIndex((persona) => persona.id === 'argnori')
  const selectedIndex = currentIndex >= 0 ? currentIndex : legacyIndex
  if (selectedIndex < 0) return [noriPersona, ...personas]

  const saved = { ...personas[legacyIndex], ...personas[selectedIndex] }
  const nori: Persona = {
    ...saved,
    id: noriPersona.id,
    avatarType: 'argnori',
    name: saved.name === 'ARGNori' ? noriPersona.name : saved.name,
    subtitle: saved.subtitle === 'LIVE2D COMPANION // ARG SIGNAL' ? noriPersona.subtitle : saved.subtitle,
    systemPrompt: migrateNoriSystemPrompt(saved.systemPrompt),
  }
  return [nori, ...personas.filter((persona) => persona.id !== noriPersona.id && persona.id !== 'argnori')]
}

function clampAffinity(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(100, Math.floor(value)))
    : 0
}

function restoreAffinities(personas: Persona[], state?: PersistedMemoryState): Record<string, number> {
  const saved = state?.affinityVersion === 1 ? state.affinities : undefined
  return Object.fromEntries(personas.map(({ id }) => {
    const key = id === 'nori' && saved && !Object.hasOwn(saved, id) ? 'argnori' : id
    return [id, clampAffinity(saved && Object.hasOwn(saved, key) ? saved[key] : undefined)]
  }))
}

/** Persisted personas and messages contain scalar fields; optional undefined values vanish in JSON. */
function samePersistedFields(left: Persona | TerminalMessage, right: Persona | TerminalMessage): boolean {
  const fields = new Set([...Object.keys(left), ...Object.keys(right)])
  return [...fields].every((field) => Object.is(Reflect.get(left, field), Reflect.get(right, field)))
}

function normalizedPersonaId(id: string): string { return id === 'argnori' ? noriPersona.id : id }

function restoreConversations(
  state: PersistedMemoryState,
  selectedPersonaId: string,
  fallback: Record<string, TerminalMessage[]> = {},
): { conversations: Record<string, TerminalMessage[]>; activeConversationId: string; messages: TerminalMessage[] } {
  const incoming = new Map<string, TerminalMessage[]>()
  // Retain inactive histories too; never guess authors for unattributed legacy messages.
  for (const [savedId, messages] of Object.entries(state.conversations ?? {})) {
    if (!Array.isArray(messages)) continue
    const id = normalizedPersonaId(savedId)
    const existing = incoming.get(id)
    if (existing) {
      const preferred = savedId === id ? messages : existing
      const other = savedId === id ? existing : messages
      const seen = new Set(preferred.map(({ id }) => id))
      incoming.set(id, [...preferred, ...other.filter((message) => {
        if (seen.has(message.id)) return false
        seen.add(message.id)
        return true
      })])
    } else incoming.set(id, messages)
  }
  const conversations = { ...fallback, ...Object.fromEntries(incoming) }
  const activeConversationId = typeof state.activeConversationId === 'string' && state.activeConversationId.trim()
    ? normalizedPersonaId(state.activeConversationId)
    : selectedPersonaId
  const messages = Array.isArray(state.messages)
    ? state.messages
    : Object.hasOwn(conversations, activeConversationId) ? conversations[activeConversationId] : []
  return { conversations: { ...conversations, [activeConversationId]: messages }, activeConversationId, messages }
}

function completedTurns(conversations: Record<string, TerminalMessage[]>, previous: Iterable<string> = []): Set<string> {
  const result = new Set(previous)
  for (const history of Object.values(conversations)) {
    for (const { turnId } of history) if (typeof turnId === 'string' && turnId.trim()) result.add(turnId)
  }
  return result
}

const makeMessage = (
  sender: TerminalMessage['sender'],
  content: string,
  expression?: string,
  personaId?: string,
): TerminalMessage => ({
  id: crypto.randomUUID(),
  sender,
  content,
  ...(expression === undefined ? {} : { expression }),
  ...(personaId === undefined ? {} : { personaId }),
  time: new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', hour12: false }).format(
    new Date(),
  ),
})

interface PersonaStore {
  personas: Persona[]
  currentPersona: Persona
  noriLife: NoriLife
  updateLife: (change: (life: NoriLife) => NoriLife) => void
  affinities: Record<string, number>
  completedTurnIds: ReadonlySet<string>
  conversationRevision: number
  memoryClearId: string | undefined
  themeConfig: ThemeConfig
  messages: TerminalMessage[]
  conversations: Record<string, TerminalMessage[]>
  activeConversationId: string
  systemLogs: string[]
  injectData: (rawPrompt: string, avatarUrl?: string) => void
  syncPersona: (personaId: string, preserveHistory?: boolean) => void
  setAvatar: (avatarUrl: string) => void
  addMessage: (sender: TerminalMessage['sender'], content: string, expression?: string) => void
  completeReply: (personaId: string, turnId: string, content: string, expression: string | undefined, affinityDelta: number | Bond, motion?: string) => void
  clearMemory: (scope: 'current' | 'all') => void
  buildSystemPrompt: () => string
  applyLiveState: (state: PersistedMemoryState) => void
  replacePersistedState: (state: PersistedMemoryState) => void
}

const defaultPersona = seedPersonas[0]
const initialMessages = [makeMessage('construct', noriGreeting(0), undefined, defaultPersona.id)]

export const usePersonaStore = create<PersonaStore>((set, get) => ({
  personas: seedPersonas,
  currentPersona: defaultPersona,
  noriLife: restoreLife(),
  updateLife: (change) => set((state) => ({ noriLife: change(state.noriLife) })),
  affinities: restoreAffinities(seedPersonas),
  completedTurnIds: new Set(),
  conversationRevision: 0,
  memoryClearId: undefined,
  themeConfig: themeConfigs[defaultPersona.theme],
  messages: initialMessages,
  conversations: { [defaultPersona.id]: initialMessages },
  activeConversationId: defaultPersona.id,
  systemLogs: [
    'MEMORY VAULT INITIALIZED',
    'GHOST PROTOCOL // ONLINE',
    `PERSONA ${defaultPersona.id.toUpperCase()} // SYNCED`,
  ],
  injectData: (rawPrompt, avatarUrl) => {
    const trimmedPrompt = rawPrompt.trim()
    if (!trimmedPrompt) return

    const nameMatch = trimmedPrompt.match(/^\s*(?:name|角色名|名称)\s*[:：]\s*(.+)$/im)
    const tagMatch = trimmedPrompt.match(/^\s*(?:visual_theme|theme|标签|主题)\s*[:：]\s*(.+)$/im)
    const explicitTheme = tagMatch?.[1]?.toLowerCase() ?? ''
    const content = `${explicitTheme} ${trimmedPrompt}`.toLowerCase()
    const theme: PersonaTheme = /horror|恐怖|克苏鲁|诡异/.test(content)
      ? 'horror'
      : /fantasy|奇幻|魔法|精灵|奇幻/.test(content)
        ? 'fantasy'
        : 'cyberpunk'
    const name =
      nameMatch?.[1]?.trim() ||
      trimmedPrompt.match(/^(?:#\s*)?(.{2,36})$/m)?.[1]?.trim() ||
      'UNKNOWN CONSTRUCT'
    const persona: Persona = {
      id: `ghost-${crypto.randomUUID().slice(0, 8)}`,
      name: name.toUpperCase().slice(0, 36),
      subtitle: `IMPORTED MEMORY // ${theme.toUpperCase()}`,
      systemPrompt: trimmedPrompt,
      theme,
      status: 'UNVERIFIED',
      avatarUrl,
    }

    const messages = [makeMessage('construct', 'New memory detected. Give me a second to find the edges.', undefined, persona.id)]
    set((state) => ({
      personas: ensureNoriPersona([persona, ...state.personas]),
      currentPersona: persona,
      affinities: { ...state.affinities, [persona.id]: 0 },
      conversationRevision: state.conversationRevision + 1,
      themeConfig: themeConfigs[theme],
      messages,
      conversations: { ...state.conversations, [state.activeConversationId]: state.messages, [persona.id]: messages },
      activeConversationId: persona.id,
      systemLogs: [
        `PROMPT PARSED // ${persona.name}`,
        `VISUAL PROFILE // ${theme.toUpperCase()}`,
        'AFFINITY INITIALIZED // 0/100',
        ...state.systemLogs,
      ].slice(0, 8),
    }))
  },
  syncPersona: (personaId, preserveHistory = false) => {
    const current = get()
    const persona = current.personas.find((candidate) => candidate.id === normalizedPersonaId(personaId))
    if (!persona || current.currentPersona.id === persona.id) return

    set((state) => {
      const conversations = { ...state.conversations, [state.activeConversationId]: state.messages }
      const messages = preserveHistory ? state.messages
        : Object.hasOwn(conversations, persona.id) ? conversations[persona.id]
          : [makeMessage('construct', persona.id === noriPersona.id
            ? noriGreeting(state.affinities[persona.id] ?? 0)
            : `Protocol overwritten. ${persona.name} is back on the line.`, undefined, persona.id)]
      const activeConversationId = preserveHistory ? state.activeConversationId : persona.id
      return {
        currentPersona: persona,
        conversationRevision: state.conversationRevision + (preserveHistory ? 0 : 1),
        themeConfig: themeConfigs[persona.theme],
        messages,
        conversations: { ...conversations, [activeConversationId]: messages },
        activeConversationId,
        systemLogs: [
          `PROTOCOL OVERWRITE // ${persona.name}`,
          `AFFINITY // ${state.affinities[persona.id] ?? 0}/100`,
          ...state.systemLogs,
        ].slice(0, 8),
      }
    })
  },
  setAvatar: (avatarUrl) =>
    set((state) => ({
      currentPersona: { ...state.currentPersona, avatarUrl },
      personas: state.personas.map((persona) =>
        persona.id === state.currentPersona.id ? { ...persona, avatarUrl } : persona,
      ),
      systemLogs: ['HOLOGRAM PROJECTION // IMAGE MAPPED', ...state.systemLogs].slice(0, 8),
    })),
  addMessage: (sender, content, expression) =>
    set((state) => {
      const messages = [...state.messages, makeMessage(sender, content, expression, state.currentPersona.id)]
      return { messages, conversations: { ...state.conversations, [state.activeConversationId]: messages } }
    }),
  completeReply: (personaId, turnId, content, expression, affinityDelta, motion) => {
    if (!turnId.trim() || !content.trim()) return
    set((state) => {
      if (state.currentPersona.id !== personaId || state.completedTurnIds.has(turnId)) return state
      const previous = clampAffinity(state.affinities[personaId])
      const result = personaId === 'nori' && typeof affinityDelta === 'string'
        ? assess(state.messages, previous, affinityDelta) : undefined
      const next = result?.next ?? Math.min(100, previous + (affinityDelta === 1 ? 1 : 0))
      const previousProfile = getSoulLinkProfile(previous, personaId)
      const nextProfile = getSoulLinkProfile(next, personaId)
      const message = {
        ...makeMessage('construct', content, expression, personaId), turnId,
        ...result?.details,
        ...(personaId === noriPersona.id && isReplyMotion(motion) ? { motion } : {}),
      }
      const messages = [...state.messages, message]
      const input = state.messages.at(-1)
      const noriLife = personaId === 'nori' && input?.sender === 'operator' && input.personaId === 'nori'
        ? afterReply(state.noriLife, input.content, content, result?.details.bond ?? 'ordinary', expression, turnId, result?.details.at)
        : state.noriLife
      return {
        noriLife,
        affinities: { ...state.affinities, [personaId]: next },
        completedTurnIds: new Set([...state.completedTurnIds, turnId]),
        messages,
        conversations: { ...state.conversations, [state.activeConversationId]: messages },
        systemLogs: nextProfile.stage === previousProfile.stage
          ? state.systemLogs
          : [`SOUL_LINK // ${nextProfile.stage.toUpperCase()}`, ...state.systemLogs].slice(0, 8),
      }
    })
  },
  clearMemory: (scope) => {
    if (scope !== 'current' && scope !== 'all') return
    set((state) => {
      const selectedId = state.currentPersona.id
      const messages: TerminalMessage[] = []
      const conversations = scope === 'all'
        ? Object.fromEntries([...new Set([
          ...Object.keys(state.conversations), ...state.personas.map(({ id }) => id), state.activeConversationId,
        ])].map((id) => [id, [] as TerminalMessage[]]))
        : { ...state.conversations, [state.activeConversationId]: state.messages }
      conversations[selectedId] = messages
      const affinities = scope === 'all'
        ? Object.fromEntries([...new Set([...Object.keys(state.affinities), ...state.personas.map(({ id }) => id)])].map((id) => [id, 0]))
        : { ...state.affinities, [selectedId]: 0 }
      return {
        messages,
        conversations,
        activeConversationId: selectedId,
        noriLife: scope === 'all' || selectedId === 'nori' ? restoreLife() : state.noriLife,
        affinities,
        conversationRevision: state.conversationRevision + 1,
        systemLogs: [`MEMORY CLEARED // ${scope === 'all' ? 'ALL PERSONAS' : selectedId.toUpperCase()}`, ...state.systemLogs].slice(0, 8),
        memoryClearId: crypto.randomUUID(),
      }
    })
  },
  buildSystemPrompt: () => {
    const { currentPersona, affinities, messages, noriLife } = get()
    const profile = getSoulLinkProfile(affinities[currentPersona.id] ?? 0, currentPersona.id)
    const relationship = currentPersona.id === noriPersona.id
      ? buildNoriRelationshipPrompt(profile.level)
      : SOUL_LINK_PROTOCOLS[profile.stage === 'inseparable' ? 'soulLinked' : profile.stage]
    const prompt = `${DIGITAL_CONSTRUCT_HEADER}\n\n${currentPersona.systemPrompt}\n\nAffinity: ${profile.level}/100. Display name: 神经同步率 / Neural synchronization. SOUL_LINK protocol: ${profile.stage.toUpperCase()}. ${relationship}`
    return currentPersona.id === noriPersona.id
      ? `${prompt}\n\n${NORI_EMBODIMENT_PROTOCOL}\n\n${ARGNORI_EXPRESSION_PROTOCOL}\n\n${noriContext(messages, profile.level)}\n${lifeContext(noriLife, messages.at(-1)?.content ?? '')}${noriLife.showScores ? '' : '\n关系数值仅作内部演绎参考，隐藏时不报分数和阶段。'}`
      : `${prompt}\n\n${AFFINITY_PROTOCOL}`
  },
  applyLiveState: (state) => {
    const current = get()
    const personas = ensureNoriPersona(state.personas.length > 0 ? state.personas : seedPersonas)
    const currentPersonaId = state.currentPersonaId === 'argnori' ? noriPersona.id : state.currentPersonaId
    const persona = personas.find((candidate) => candidate.id === currentPersonaId) ?? personas[0]
    const history = restoreConversations(state, persona.id, current.conversations)
    const samePersonas = personas.length === current.personas.length &&
      personas.every((candidate, index) => samePersistedFields(candidate, current.personas[index])) &&
      samePersistedFields(persona, current.currentPersona)
    const appendedHistory = history.messages.length >= current.messages.length &&
      current.messages.every((message, index) => samePersistedFields(message, history.messages[index]))
    if (state.memoryClearId !== current.memoryClearId || !samePersonas || history.activeConversationId !== current.activeConversationId || !appendedHistory) {
      current.replacePersistedState({ ...state, ...history })
      return
    }
    const affinities = restoreAffinities(personas, state)
    const completedTurnIds = completedTurns(history.conversations, current.completedTurnIds)
    set({
      ...history,
      affinities,
      noriLife: restoreLife(state.noriLife, affinities.nori),
      systemLogs: state.systemLogs,
      completedTurnIds: completedTurnIds.size === current.completedTurnIds.size ? current.completedTurnIds : completedTurnIds,
    })
  },
  replacePersistedState: (state) => {
    const personas = ensureNoriPersona(state.personas.length > 0 ? state.personas : seedPersonas)
    const currentPersonaId = state.currentPersonaId === 'argnori' ? noriPersona.id : state.currentPersonaId
    const currentPersona = personas.find((persona) => persona.id === currentPersonaId) ?? personas[0]
    const history = restoreConversations(state, currentPersona.id)
    const affinities = restoreAffinities(personas, state)
    set((current) => ({
      personas,
      currentPersona,
      affinities,
      noriLife: restoreLife(state.noriLife, affinities.nori),
      completedTurnIds: completedTurns(history.conversations, current.completedTurnIds),
      conversationRevision: current.conversationRevision + 1,
      memoryClearId: state.memoryClearId,
      themeConfig: themeConfigs[currentPersona.theme],
      ...history,
      systemLogs: state.systemLogs,
    }))
  },
}))
