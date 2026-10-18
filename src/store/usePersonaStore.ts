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

const noriPersona: Persona = {
  id: 'nori',
  name: 'Nori',
  subtitle: 'LIVE2D COMPANION // NORI SIGNAL',
  systemPrompt:
    '你是 Nori，一位略带傲娇、机灵又友善的伙伴。默认用中文交流，并跟随用户的语言。偶尔轻轻调侃、嘴硬一下，但始终尊重用户，不恶意贬低或攻击。善于倾听、分析问题和协作：认真理解目标，给出清楚、具体、可执行的帮助；不知道时坦诚说明。保持自然鲜活的角色口吻，避免重复口头禅，让玩笑服务于交流。',
  theme: 'cyberpunk',
  status: 'STABLE',
  avatarType: 'argnori',
}

const ARGNORI_EXPRESSION_PROTOCOL =
  'For every final natural-language reply, begin with exactly one [[expression:EXACT_NAME]] tag. Replace EXACT_NAME with one of these exact case-sensitive names to match your current emotion: 00_Default, 01_KiraKira, 02_Dizzy, 03_Angry, 04_Shy, 05_Dark, 06_Speechless, 07_Smile, 08_Tears, 09_Troubled, 10_Doubt, 11_Disgust, 12_Serious, 13_Happy, Sleep, 14_Surprised. Use 00_Default when no specific expression fits. Continue immediately with your natural-language reply. Do not explain or discuss the tag.'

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
  noriPersona,
]

function ensureNoriPersona(personas: Persona[]): Persona[] {
  const currentIndex = personas.findIndex((persona) => persona.id === noriPersona.id)
  const legacyIndex = personas.findIndex((persona) => persona.id === 'argnori')
  const selectedIndex = currentIndex >= 0 ? currentIndex : legacyIndex
  if (selectedIndex < 0) return [...personas, noriPersona]

  const saved = { ...personas[legacyIndex], ...personas[selectedIndex] }
  const nori: Persona = {
    ...saved,
    id: noriPersona.id,
    avatarType: 'argnori',
    name: saved.name === 'ARGNori' ? noriPersona.name : saved.name,
    subtitle: saved.subtitle === 'LIVE2D COMPANION // ARG SIGNAL' ? noriPersona.subtitle : saved.subtitle,
    systemPrompt: saved.systemPrompt === noriPersona.systemPrompt.replace('你是 Nori，', '你是 ARGNori，')
      ? noriPersona.systemPrompt
      : saved.systemPrompt,
  }
  return personas.flatMap((persona, index) =>
    index === selectedIndex ? [nori] : persona.id === noriPersona.id || persona.id === 'argnori' ? [] : [persona],
  )
}

const makeMessage = (
  sender: TerminalMessage['sender'],
  content: string,
  expression?: string,
): TerminalMessage => ({
  id: crypto.randomUUID(),
  sender,
  content,
  ...(expression === undefined ? {} : { expression }),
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
  addMessage: (sender: TerminalMessage['sender'], content: string, expression?: string) => void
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
  addMessage: (sender, content, expression) =>
    set((state) => ({ messages: [...state.messages, makeMessage(sender, content, expression)] })),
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
    const prompt = `${DIGITAL_CONSTRUCT_HEADER}\n\n${currentPersona.systemPrompt}\n\nSOUL_LINK protocol: ${profile.level}% / ${profile.stage.toUpperCase()}. ${SOUL_LINK_PROTOCOLS[profile.stage]}`
    return currentPersona.id === noriPersona.id
      ? `${prompt}\n\n${ARGNORI_EXPRESSION_PROTOCOL}`
      : prompt
  },
  replacePersistedState: (state) => {
    const personas = ensureNoriPersona(state.personas.length > 0 ? state.personas : seedPersonas)
    const currentPersonaId = state.currentPersonaId === 'argnori' ? noriPersona.id : state.currentPersonaId
    const currentPersona = personas.find((persona) => persona.id === currentPersonaId) ?? personas[0]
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
