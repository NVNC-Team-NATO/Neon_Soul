import type { Persona, TerminalMessage } from './types'
import type { Locale } from './i18n'

export interface DesktopPetState {
  active: boolean
  occluded: boolean
}

export interface MemoryUpdateContext {
  kind: 'live' | 'import'
}

export interface PersistedMemoryState {
  personas: Persona[]
  currentPersonaId?: string
  /** Legacy cosmetic scores are accepted on import but do not become affinity. */
  syncRate?: number
  messages: TerminalMessage[]
  /** Per-persona conversations; older vaults migrate their global messages on load. */
  conversations?: Record<string, TerminalMessage[]>
  /** Conversation owner stays fixed during agent-directed persona switches. */
  activeConversationId?: string
  /** Changes when memory is cleared so peers also invalidate empty conversations. */
  memoryClearId?: string
  systemLogs: string[]
  soulLink?: number
  affinities?: Record<string, number>
  noriLife?: import('./personas/nori-life').NoriLife
  affinityVersion?: 1
}

interface NeonSoulDesktop {
  isElectron: boolean
  openNoriFolder?: () => Promise<void>
  noriPage?: (action: 'save_nori_page' | 'read_nori_page', args: Record<string, unknown>) => Promise<{
    error?: string; saved?: boolean; found?: boolean; id?: string; text?: string
  }>
  loadState: () => Promise<PersistedMemoryState | null>
  saveState: (state: PersistedMemoryState) => Promise<{ saved: boolean }>
  exportState: (state: PersistedMemoryState) => Promise<{ canceled: boolean; filePath?: string }>
  importState: () => Promise<{ canceled: boolean; state?: PersistedMemoryState }>
  chooseImage: () => Promise<string | null>
  chooseAudio: () => Promise<string | null>
  chooseFolder: () => Promise<string | null>
  getWorkspace: () => Promise<WorkspaceInfo>
  selectWorkspace: () => Promise<WorkspaceInfo>
  setWorkspacePermissionMode: (mode: WorkspacePermissionMode) => Promise<WorkspaceInfo>
  listWorkspaceFiles: (relativePath?: string) => Promise<{ files: WorkspaceEntry[] }>
  readWorkspaceFile: (relativePath: string) => Promise<{ path: string; content: string }>
  writeWorkspaceFile: (relativePath: string, content: string, append?: boolean) => Promise<{ path: string; written: boolean }>
  runWorkspaceCommand: (command: string) => Promise<{ exitCode: number | null; output: string }>
  notify: (title: string, body: string) => Promise<void>
  onExportRequest: (callback: () => void) => () => void
  enterPetMode?: () => Promise<DesktopPetState>
  exitPetMode?: () => Promise<DesktopPetState>
  getPetState?: () => Promise<DesktopPetState>
  onPetStateChanged?: (callback: (state: DesktopPetState) => void) => () => void
  onMemoryUpdated?: (callback: (state: PersistedMemoryState, context?: MemoryUpdateContext) => void) => () => void
  setPetMousePassthrough?: (ignore: boolean) => Promise<{ ignoring: boolean }>
  scanPetScreen?: (locale: Locale) => Promise<{ image: string } | null>
}

export type WorkspacePermissionMode = 'ask' | 'full-access'

export interface WorkspaceInfo {
  selected: boolean
  root: string | null
  roots?: string[]
  permissionMode: WorkspacePermissionMode
}

export interface WorkspaceEntry {
  name: string
  path: string
  type: 'directory' | 'file' | 'other'
}

declare global {
  interface Window {
    neonSoulDesktop?: NeonSoulDesktop
  }
}

const browserStorageKey = 'neon-soul-memory-state'

export const desktop = {
  get isElectron() {
    return Boolean(window.neonSoulDesktop?.isElectron)
  },
  async load(): Promise<PersistedMemoryState | null> {
    if (window.neonSoulDesktop) return window.neonSoulDesktop.loadState()
    const saved = window.localStorage.getItem(browserStorageKey)
    return saved ? JSON.parse(saved) as PersistedMemoryState : null
  },
  async save(state: PersistedMemoryState) {
    if (window.neonSoulDesktop) return window.neonSoulDesktop.saveState(state)
    window.localStorage.setItem(browserStorageKey, JSON.stringify(state))
    return { saved: true }
  },
  export: (state: PersistedMemoryState) =>
    window.neonSoulDesktop?.exportState(state) ?? Promise.resolve({ canceled: true }),
  import: () =>
    window.neonSoulDesktop?.importState() ?? Promise.resolve({ canceled: true }),
  chooseImage: () => window.neonSoulDesktop?.chooseImage() ?? Promise.resolve(null),
  chooseAudio: () => window.neonSoulDesktop?.chooseAudio() ?? Promise.resolve(null),
  chooseFolder: () => window.neonSoulDesktop?.chooseFolder() ?? Promise.resolve(null),
  getWorkspace: (): Promise<WorkspaceInfo> => window.neonSoulDesktop?.getWorkspace()
    ?? Promise.resolve({ selected: false, root: null, permissionMode: 'ask' }),
  selectWorkspace: (): Promise<WorkspaceInfo> => window.neonSoulDesktop?.selectWorkspace()
    ?? Promise.resolve({ selected: false, root: null, permissionMode: 'ask' }),
  setWorkspacePermissionMode: (mode: WorkspacePermissionMode): Promise<WorkspaceInfo> => {
    if (window.neonSoulDesktop) {
      if (!window.neonSoulDesktop.setWorkspacePermissionMode) {
        return Promise.reject(new Error('Agent permissions require an updated desktop app.'))
      }
      return window.neonSoulDesktop.setWorkspacePermissionMode(mode)
    }
    return mode === 'ask'
      ? Promise.resolve({ selected: false, root: null, permissionMode: 'ask' })
      : Promise.reject(new Error('Full Access requires the desktop app.'))
  },
  listWorkspaceFiles: (relativePath?: string) => {
    if (!window.neonSoulDesktop) return Promise.reject(new Error('Workspace tools require the desktop app.'))
    return window.neonSoulDesktop.listWorkspaceFiles(relativePath)
  },
  readWorkspaceFile: (relativePath: string) => {
    if (!window.neonSoulDesktop) return Promise.reject(new Error('Workspace tools require the desktop app.'))
    return window.neonSoulDesktop.readWorkspaceFile(relativePath)
  },
  writeWorkspaceFile: (relativePath: string, content: string, append = false) => {
    if (!window.neonSoulDesktop) return Promise.reject(new Error('Workspace tools require the desktop app.'))
    return window.neonSoulDesktop.writeWorkspaceFile(relativePath, content, append)
  },
  runWorkspaceCommand: (command: string) => {
    if (!window.neonSoulDesktop) return Promise.reject(new Error('Workspace tools require the desktop app.'))
    return window.neonSoulDesktop.runWorkspaceCommand(command)
  },
  notify: (title: string, body: string) => window.neonSoulDesktop?.notify(title, body) ?? Promise.resolve(),
  onExportRequest: (callback: () => void): (() => void) => window.neonSoulDesktop?.onExportRequest(callback) ?? (() => {}),
  enterPetMode: (): Promise<DesktopPetState> => window.neonSoulDesktop?.enterPetMode?.()
    ?? Promise.resolve({ active: true, occluded: false }),
  exitPetMode: (): Promise<DesktopPetState> => window.neonSoulDesktop?.exitPetMode?.()
    ?? Promise.resolve({ active: false, occluded: false }),
  getPetState: (): Promise<DesktopPetState> => window.neonSoulDesktop?.getPetState?.()
    ?? Promise.resolve({ active: false, occluded: false }),
  onPetStateChanged: (callback: (state: DesktopPetState) => void): (() => void) =>
    window.neonSoulDesktop?.onPetStateChanged?.(callback) ?? (() => {}),
  onMemoryUpdated: (callback: (state: PersistedMemoryState, context?: MemoryUpdateContext) => void): (() => void) =>
    window.neonSoulDesktop?.onMemoryUpdated?.(callback) ?? (() => {}),
  setPetMousePassthrough: (ignore: boolean): Promise<{ ignoring: boolean }> =>
    window.neonSoulDesktop?.setPetMousePassthrough?.(ignore) ?? Promise.resolve({ ignoring: false }),
}
