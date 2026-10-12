export type PersonaTheme = 'cyberpunk' | 'fantasy' | 'horror'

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
}

export interface TerminalMessage {
  id: string
  sender: 'construct' | 'operator'
  content: string
  time: string
}
