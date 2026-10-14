import { create } from 'zustand'
import type { PersistedMemoryState } from '../desktop'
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

const seedPersonas: Persona[] = [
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

const makeMessage = (
  sender: TerminalMessage['sender'],
  content: string,
): TerminalMessage => ({
  id: crypto.randomUUID(),
  sender,
  content,
  time: new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', hour12: false }).format(
    new Date(),
  ),
})

interface PersonaStore {
  personas: Persona[]
  currentPersona: Persona
  syncRate: number
  soulLink: number
  themeConfig: ThemeConfig
  messages: TerminalMessage[]
  systemLogs: string[]
  injectData: (rawPrompt: string, avatarUrl?: string) => void
  syncPersona: (personaId: string, preserveHistory?: boolean) => void
  setAvatar: (avatarUrl: string) => void
  addMessage: (sender: TerminalMessage['sender'], content: string) => void
  recordOperatorInteraction: (content: string) => void
  buildSystemPrompt: () => string
  replacePersistedState: (state: PersistedMemoryState) => void
}

const defaultPersona = seedPersonas[0]

export const usePersonaStore = create<PersonaStore>((set, get) => ({
  personas: seedPersonas,
  currentPersona: defaultPersona,
  syncRate: 86,
  soulLink: 12,
  themeConfig: themeConfigs[defaultPersona.theme],
  messages: [
    makeMessage(
      'construct',
      'Signal acquired. I was starting to think the whole city forgot how to listen.',
    ),
    makeMessage('construct', 'Tell me what you came here carrying, operator.'),
  ],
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

    set((state) => ({
      personas: [persona, ...state.personas],
      currentPersona: persona,
      syncRate: 38,
      themeConfig: themeConfigs[theme],
      messages: [
        makeMessage('construct', 'New memory detected. Give me a second to find the edges.'),
      ],
      systemLogs: [
        `PROMPT PARSED // ${persona.name}`,
        `VISUAL PROFILE // ${theme.toUpperCase()}`,
        'NEURAL HANDSHAKE // 38%',
        ...state.systemLogs,
      ].slice(0, 8),
    }))
  },
  syncPersona: (personaId, preserveHistory = false) => {
    const persona = get().personas.find((candidate) => candidate.id === personaId)
    if (!persona) return

    set((state) => ({
      currentPersona: persona,
      syncRate: persona.id === state.currentPersona.id ? state.syncRate : 72,
      themeConfig: themeConfigs[persona.theme],
      messages: preserveHistory
        ? state.messages
        : [makeMessage('construct', `Protocol overwritten. ${persona.name} is back on the line.`)],
      systemLogs: [
        `PROTOCOL OVERWRITE // ${persona.name}`,
        `NEURAL HANDSHAKE // ${persona.id === state.currentPersona.id ? state.syncRate : 72}%`,
        ...state.systemLogs,
      ].slice(0, 8),
    }))
  },
  setAvatar: (avatarUrl) =>
    set((state) => ({
      currentPersona: { ...state.currentPersona, avatarUrl },
      personas: state.personas.map((persona) =>
        persona.id === state.currentPersona.id ? { ...persona, avatarUrl } : persona,
      ),
      systemLogs: ['HOLOGRAM PROJECTION // IMAGE MAPPED', ...state.systemLogs].slice(0, 8),
    })),
  addMessage: (sender, content) =>
    set((state) => ({ messages: [...state.messages, makeMessage(sender, content)] })),
  recordOperatorInteraction: (content) => {
    const normalized = content.toLowerCase()
    const meaningfulInput = content.trim().length >= 12
    const personalSignal = /谢谢|感谢|请|喜欢|信任|关心|陪|想你|thanks|thank you|please|trust|care|miss|love/.test(normalized)
    const depthBonus = content.trim().length >= 240 ? 2 : content.trim().length >= 80 ? 1 : 0
    const gain = (meaningfulInput ? 1 : 0) + depthBonus + (personalSignal ? 1 : 0)
    if (gain === 0) return

    set((state) => {
      const previousProfile = getSoulLinkProfile(state.soulLink)
      const soulLink = Math.min(100, state.soulLink + gain)
      const nextProfile = getSoulLinkProfile(soulLink)
      return {
        soulLink,
        systemLogs: nextProfile.stage === previousProfile.stage
          ? state.systemLogs
          : [`SOUL_LINK // ${nextProfile.stage.toUpperCase()}`, ...state.systemLogs].slice(0, 8),
      }
    })
  },
  buildSystemPrompt: () => {
    const { currentPersona, soulLink } = get()
    const profile = getSoulLinkProfile(soulLink)
    return `${DIGITAL_CONSTRUCT_HEADER}\n\n${currentPersona.systemPrompt}\n\nSOUL_LINK protocol: ${profile.level}% / ${profile.stage.toUpperCase()}. ${SOUL_LINK_PROTOCOLS[profile.stage]}`
  },
  replacePersistedState: (state) => {
    const personas = state.personas.length > 0 ? state.personas : seedPersonas
    const currentPersona = personas.find((persona) => persona.id === state.currentPersonaId) ?? personas[0]
    set({
      personas,
      currentPersona,
      syncRate: Math.max(0, Math.min(100, state.syncRate)),
      soulLink: Math.max(0, Math.min(100, state.soulLink ?? 12)),
      themeConfig: themeConfigs[currentPersona.theme],
      messages: state.messages,
      systemLogs: state.systemLogs,
    })
  },
}))
