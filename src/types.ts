export type PersonaTheme = 'cyberpunk' | 'fantasy' | 'horror'
export type SoulLinkStage =
  | 'coldBoot'
  | 'signalAcquired'
  | 'trustHandshake'
  | 'neuralResonance'
  | 'ghostProtocol'
  | 'soulLinked'
  | 'inseparable'

export interface SoulLinkProfile {
  stage: SoulLinkStage
  level: number
}

export function getSoulLinkProfile(value: number, personaId?: string): SoulLinkProfile {
  const level = Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : 0
  if (level < 16) return { stage: 'coldBoot', level }
  if (level < 33) return { stage: 'signalAcquired', level }
  if (level < 50) return { stage: 'trustHandshake', level }
  if (level < 70) return { stage: 'neuralResonance', level }
  if (level < 85) return { stage: 'ghostProtocol', level }
  if (personaId === 'nori' && level >= 95) return { stage: 'inseparable', level }
  return { stage: 'soulLinked', level }
}

export interface ThemeConfig {
  accent: string
  accentRgb: string
  background: string
  label: string
  fontFamily: string
}

export interface Persona {
  id: string
  name: string
  subtitle: string
  systemPrompt: string
  theme: PersonaTheme
  status: string
  avatarUrl?: string
  avatarType?: 'argnori'
}

export interface TerminalMessage {
  id: string
  sender: 'construct' | 'operator'
  content: string
  time: string
  expression?: string
  /** Optional native Live2D reaction, played only for a newly completed Nori reply. */
  motion?: string
  /** Present only on a successfully completed AI reply. */
  turnId?: string
  bond?: string
  at?: number
  tenths?: number
  /** Author persona, also stored on greetings and partial replies. */
  personaId?: string
}
