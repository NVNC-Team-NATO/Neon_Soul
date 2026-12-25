import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  Activity, BookOpen, ArrowLeft, ArrowUpRight, AudioLines, ChevronDown, CircleHelp, Command, Cpu, Database, Orbit,
  Disc3, Download, Fingerprint, FolderOpen, Languages, Monitor, Plus, Radio, Settings2, Shield, Sparkles, Upload, Wifi,
} from 'lucide-react'
import { DeepSeekSettings } from './components/DeepSeekSettings'
import { MemorySettings } from './components/MemorySettings'
import { PersonaInjector } from './components/PersonaInjector'
import { TerminalWindow } from './components/TerminalWindow'
import { usePersonaStore } from './store/usePersonaStore'
import { getNoriExpressionRuntime } from './live2d/nori-expression-runtime'
import { desktop, type DesktopPetState, type PersistedMemoryState } from './desktop'
import { getSoulLinkProfile, type PersonaTheme } from './types'
import { personaStatus, personaSubtitle, soulLinkLabel, systemLogLabel, themeLabel, translate, type Locale } from './i18n'

const HoloAvatar = lazy(() =>
  import('./components/HoloAvatar').then((module) => ({ default: module.HoloAvatar })),
)
const ARGNoriAvatar = lazy(() =>
  import('./components/ARGNoriAvatar').then((module) => ({ default: module.ARGNoriAvatar })),
)
const DesktopPet = lazy(() => import('./components/DesktopPet').then((module) => ({ default: module.DesktopPet })))
const requestedPetSurface = new URLSearchParams(window.location.search).get('pet')
const petSurface = requestedPetSurface === 'body' || requestedPetSurface === 'chat' ? requestedPetSurface : null

const themeIcons: Record<PersonaTheme, string> = {
  cyberpunk: '◈',
  fantasy: '✳',
  horror: '⌁',
}

function App() {
  const diaryRef = useRef<() => void>(null)
  const [folderError, setFolderError] = useState(false)
  const roomDialog = useRef<HTMLDialogElement>(null)
  const [roomOpen, setRoomOpen] = useState(false)
  const [isInjectorOpen, setIsInjectorOpen] = useState(false)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isMemorySettingsOpen, setIsMemorySettingsOpen] = useState(false)
  const [mobilePane, setMobilePane] = useState<'chat' | 'character'>('chat')
  const [petState, setPetState] = useState<DesktopPetState>({ active: false, occluded: false })
  const [petPreview, setPetPreview] = useState(false)
  const [petBusy, setPetBusy] = useState(false)
  const [petError, setPetError] = useState('')
  const [memoryReady, setMemoryReady] = useState(false)
  const [memoryStatus, setMemoryStatus] = useState<'ready' | 'saving' | 'saved' | 'error'>('ready')
  const nativePetActive = useRef(false)
  const [locale, setLocale] = useState<Locale>(() => {
    const savedLocale = window.localStorage.getItem('neon-soul-locale')
    return savedLocale === 'en' || savedLocale === 'zh' ? savedLocale : 'zh'
  })
  const personas = usePersonaStore((state) => state.personas)
  const currentPersona = usePersonaStore((state) => state.currentPersona)
  const affinity = usePersonaStore((state) => state.affinities[state.currentPersona.id] ?? 0)
  const showScores = usePersonaStore(state => state.noriLife.showScores)
  const normalized = Math.max(0, Math.min(100, Number.isFinite(affinity) ? Math.floor(affinity) : 0))
  const lewdness = normalized
  const themeConfig = usePersonaStore((state) => state.themeConfig)
  const systemLogs = usePersonaStore((state) => state.systemLogs)
  const syncPersona = usePersonaStore((state) => state.syncPersona)
  const replacePersistedState = usePersonaStore((state) => state.replacePersistedState)
  const applyLiveState = usePersonaStore((state) => state.applyLiveState)
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key)

  const persistedState = (): PersistedMemoryState => {
    const state = usePersonaStore.getState()
    return {
      personas: state.personas,
      currentPersonaId: state.currentPersona.id,
      messages: state.messages,
      conversations: state.conversations,
      activeConversationId: state.activeConversationId,
      memoryClearId: state.memoryClearId,
      systemLogs: state.systemLogs,
      affinities: state.affinities,
      noriLife: state.noriLife,
      affinityVersion: 1,
    }
  }

  // Track live replies before memory hydration, even when the compact head is not mounted.
  useEffect(() => { getNoriExpressionRuntime() }, [])

  useEffect(() => {
    let active = true
    let hydrated = false
    let receivingMemory = false
    let receivedVersion = 0
    let saveVersion = 0
    const apply = (state: PersistedMemoryState, live = false) => {
      receivingMemory = true
      try {
        if (live && hydrated) applyLiveState(state)
        else replacePersistedState(state)
        hydrated = true
        setMemoryReady(true)
      } finally { receivingMemory = false }
    }
    // Subscribe before loading: a newer peer update must win over an in-flight disk snapshot.
    const stopReceiving = desktop.onMemoryUpdated((state, context) => {
      if (!active) return
      receivedVersion += 1
      apply(state, context?.kind === 'live')
      setMemoryStatus('saved')
    })
    const save = () => {
      if (!hydrated || receivingMemory || petSurface === 'body' || (!petSurface && desktop.isElectron && nativePetActive.current)) return
      const version = ++saveVersion
      setMemoryStatus('saving')
      return desktop.save(persistedState()).then(() => {
        if (active && version === saveVersion) setMemoryStatus('saved')
      }).catch((error: unknown) => {
        if (active && version === saveVersion) setMemoryStatus('error')
        console.error('NEON_SOUL memory save failed:', error)
      })
    }
    const stopSaving = usePersonaStore.subscribe(save)
    const loadVersion = receivedVersion
    void desktop.load().then((state) => {
      if (!active || receivedVersion !== loadVersion) return
      if (state) apply(state)
      setMemoryStatus(state ? 'saved' : 'ready')
      hydrated = true
      setMemoryReady(true)
    }).catch((error: unknown) => {
      console.error('NEON_SOUL memory load failed:', error)
      if (active) { hydrated = true; setMemoryReady(true); setMemoryStatus('error') }
    })
    return () => { active = false; stopReceiving(); stopSaving() }
  }, [replacePersistedState, applyLiveState])

  useEffect(() => {
    let active = true
    let receivedVersion = 0
    const apply = (state: DesktopPetState) => {
      if (!active) return
      nativePetActive.current = state.active
      setPetState(state)
    }
    const unsubscribe = desktop.onPetStateChanged((state) => { receivedVersion += 1; apply(state) })
    const lookupVersion = receivedVersion
    void desktop.getPetState().then((state) => {
      if (receivedVersion === lookupVersion) apply(state)
    }).catch((error: unknown) => console.error('Desktop pet state lookup failed:', error))
    return () => { active = false; unsubscribe() }
  }, [])

  useEffect(() => {
    const petDocument = Boolean(petSurface || petPreview)
    document.documentElement.classList.toggle('desktop-pet-document', petDocument)
    return () => document.documentElement.classList.remove('desktop-pet-document')
  }, [petPreview])

  const enterPet = async () => {
    if (petBusy) return
    setPetBusy(true)
    setPetError('')
    try {
      window.dispatchEvent(new Event('neon-soul-before-view-change'))
      if (usePersonaStore.getState().currentPersona.id !== 'nori') syncPersona('nori')
      await desktop.save(persistedState())
      const state = await desktop.enterPetMode()
      setPetState(state)
      if (!desktop.isElectron) setPetPreview(true)
    } catch (error) {
      console.error('Desktop pet mode failed:', error)
      setPetError(error instanceof Error ? error.message : t('petModeError'))
    } finally { setPetBusy(false) }
  }

  const exitPet = async () => {
    try {
      window.dispatchEvent(new Event('neon-soul-before-view-change'))
      await desktop.save(persistedState())
      await desktop.exitPetMode()
      setPetPreview(false)
      setPetState({ active: false, occluded: false })
    } catch (error) {
      console.error('Desktop pet exit failed:', error)
    }
  }

  useEffect(() => desktop.onExportRequest(() => { void desktop.export(persistedState()) }), [])

  const exportMemory = async () => {
    try {
      await desktop.export(persistedState())
    } catch (error) {
      console.error('NEON_SOUL memory export failed:', error)
    }
  }

  const importMemory = async () => {
    try {
      const result = await desktop.import()
      if (!result.canceled && result.state) replacePersistedState(result.state)
    } catch (error) {
      console.error('NEON_SOUL memory import failed:', error)
      window.alert(t('memoryImportError'))
    }
  }

  const openLocalFolder = async () => {
    const folder = await desktop.chooseFolder()
    if (folder) await desktop.notify(t('folderSelected'), folder)
  }

  const selectLocalAudio = async () => {
    const audio = await desktop.chooseAudio()
    if (audio) await desktop.notify(t('audioSelected'), audio)
  }

  useEffect(() => {
    window.localStorage.setItem('neon-soul-locale', locale)
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en'
  }, [locale])

  if (!memoryReady) return null

  if (petSurface || petPreview) {
    return <Suspense fallback={null}><DesktopPet locale={locale} view={petSurface ?? 'preview'} occluded={petState.occluded} onExit={exitPet} /></Suspense>
  }

  if (desktop.isElectron && petState.active) {
    return <main className="pet-mode-placeholder"><span>{t('petModeActive')}</span><button type="button" onClick={() => void exitPet()}>{t('returnNormalView')}</button></main>
  }

  return (
    <main
      className="app-shell"
      lang={locale === 'zh' ? 'zh-CN' : 'en'}
      style={{
        '--accent': themeConfig.accent,
        '--accent-rgb': themeConfig.accentRgb,
        '--theme-background': themeConfig.background,
        '--persona-font': themeConfig.fontFamily,
      } as React.CSSProperties}
    >
      <div className="ambient-glow" />
      <dialog className="orbita" ref={roomDialog} aria-label="Orbita 02"
        onCancel={(event) => event.preventDefault()} onClose={() => setRoomOpen(false)}>
        <div className="orbita-bar">
          <button type="button" onClick={() => roomDialog.current?.close()}>
            <ArrowLeft size={16} /> {t('leaveRoom')}
          </button>
          <Orbit size={17} /> ORBITA 02
        </div>
        {roomOpen && <iframe title="Orbita 02" src="./Orbita.html" onLoad={(event) => event.currentTarget.focus()} />}
      </dialog>
      <header className="topbar">
        <a className="brand" href="#" aria-label="NEON SOUL home">
          <span className="brand-mark"><Disc3 size={21} strokeWidth={1.6} /></span>
          <span>NEON<span className="brand-light">_SOUL</span><small>{t('appSubtitle')}</small></span>
        </a>
        <div className="topbar-status">
          <span className="network-indicator"><Wifi size={15} /> {t('online')}</span>
          <span className="topbar-divider" />
          <span className="clock-readout">2089.04.17 <span>03:42:19</span></span>
          <button
            aria-label={t('languageLabel')}
            className="language-button"
            onClick={() => setLocale((activeLocale) => activeLocale === 'zh' ? 'en' : 'zh')}
            title={t('languageLabel')}
            type="button"
          >
            <Languages size={16} /> {t('switchLanguage')}
          </button>
          <button
            className="pet-mode-button"
            type="button"
            onClick={() => void enterPet()}
            disabled={petBusy}
            title={t('enterPetMode')}
          ><Monitor size={16} /> {t('petMode')}</button>
          <button
            aria-label={t('settings')}
            className="topbar-icon"
            onClick={() => setIsSettingsOpen(true)}
            title={t('settings')}
            type="button"
          >
            <Settings2 size={19} />
          </button>
          <button className="topbar-icon" onClick={() => void importMemory()} title={t('importMemory')} type="button">
            <Upload size={17} />
          </button>
          <button className="topbar-icon" onClick={() => void exportMemory()} title={t('exportMemory')} type="button">
            <Download size={17} />
          </button>
          <button className="topbar-icon" onClick={() => void openLocalFolder()} title={t('openLocalFolder')} type="button">
            <FolderOpen size={17} />
          </button>
          <button className="topbar-icon" onClick={() => void selectLocalAudio()} title={t('selectAudio')} type="button">
            <AudioLines size={17} />
          </button>
        </div>
      </header>

      {petError && <div className="pet-mode-error" role="alert">{petError}</div>}

      <div className="workspace">
        <aside className="sidebar">
          <div className="sidebar-heading"><span>{t('vault')}</span><span className="vault-count">0{personas.length}</span></div>
          <button className="inject-button" onClick={() => setIsInjectorOpen(true)}>
            <Plus size={16} /> {t('inject')} <Command size={13} />
          </button>
          <button className="room-entry" type="button" title={t('room') + ' · Orbita 02'}
            aria-label={t('room') + ' · Orbita 02'} aria-haspopup="dialog"
            onClick={() => {
              setRoomOpen(true)
              roomDialog.current?.showModal()
            }}>
            <Orbit size={21} />
            <span>{t('room')}<small>ORBITA 02</small></span>
            <ArrowUpRight size={15} />
          </button>
          <div className="persona-list">
            <div className="list-label">{t('entities')}</div>
            {personas.map((persona, index) => (
              <button
                aria-current={persona.id === currentPersona.id ? 'true' : undefined}
                className={`persona-card ${persona.id === currentPersona.id ? 'active' : ''}`}
                key={persona.id}
                onClick={() => syncPersona(persona.id)}
              >
                <span className={`persona-symbol persona-symbol-${persona.theme}`}>{themeIcons[persona.theme]}</span>
                <span className="persona-details">
                  <span className="persona-name">{persona.name}</span>
                  <span className="persona-origin">{personaStatus(locale, persona.status)} / 0{index + 1}</span>
                </span>
                <span className={`persona-led ${persona.id === currentPersona.id ? 'on' : ''}`} />
              </button>
            ))}
          </div>
          <div className="sidebar-bottom">
            <div className="sidebar-hint"><CircleHelp size={15} /><span>{t('helpVault')}</span></div>
            <div className="operator-profile">
              <div className="operator-avatar"><Fingerprint size={18} /></div>
              <div><span className="operator-name">GHOST_OPERATOR</span><span className="operator-rank">{t('clearance')}</span></div>
              <ChevronDown size={14} />
            </div>
          </div>
        </aside>

        <section className="main-stage">
          <div className="stage-heading">
            <div>
              <div className="breadcrumb">{t('breadcrumbVault')} <span>/</span> {t('activeChannel')} <span>/</span> <b>{currentPersona.name}</b></div>
              <h1>
                {locale === 'zh'
                  ? <>{t('neural')}<span>{t('link')}</span></>
                  : <>{t('neural')} <span>{t('link')}</span></>}
              </h1>
            </div>
            <div className={`session-badge memory-save-status memory-save-${memoryStatus}`} role="status"><span /> {locale === 'zh'
              ? ({ ready: '本地记忆就绪', saving: '正在保存记忆…', saved: '记忆已保存', error: '记忆保存异常' }[memoryStatus])
              : ({ ready: 'LOCAL MEMORY READY', saving: 'SAVING MEMORY…', saved: 'MEMORY SAVED', error: 'MEMORY STORAGE ERROR' }[memoryStatus])}</div>
          </div>
          <div className="mobile-view-switch" aria-label={locale === 'zh' ? '工作区视图' : 'Workspace view'}>
            <button type="button" aria-pressed={mobilePane === 'character'} onClick={() => setMobilePane('character')}>{locale === 'zh' ? '角色' : 'Character'}</button>
            <button type="button" aria-pressed={mobilePane === 'chat'} onClick={() => setMobilePane('chat')}>{locale === 'zh' ? '聊天' : 'Chat'}</button>
          </div>
          <div className="main-grid">
            <div className="chat-column" data-mobile-pane={mobilePane}>
              <div className="construct-card">
                <div className="construct-card-top">
                  <span className="section-kicker"><Sparkles size={15} /> {t('projectedEntity')}</span>
                  <span className="signal-tag"><span /> {t('signalStable')}</span>
                </div>
                <div className={`construct-content ${currentPersona.avatarType === 'argnori' ? 'construct-content-argnori' : ''}`}>
                  <div className="avatar-wrap">
                    <Suspense fallback={<div className="avatar-loading">{t('projectingMemory')}</div>}>
                      {currentPersona.avatarType === 'argnori' ? <ARGNoriAvatar key={currentPersona.id} locale={locale} /> : <HoloAvatar
                        avatarUrl={currentPersona.avatarUrl}
                        name={currentPersona.name}
                        theme={currentPersona.theme}
                      />}
                    </Suspense>
                    <div className="avatar-bracket bracket-tl" /><div className="avatar-bracket bracket-br" />
                  </div>
                  <div className="construct-info">
                    <div className="construct-id">{t('memoryId')} / {currentPersona.id.toUpperCase()}</div>
                    <h2>{currentPersona.name}<span className="title-dot">.</span></h2>
                    <p className="construct-subtitle">{personaSubtitle(locale, currentPersona.id, currentPersona.theme, currentPersona.subtitle)}</p>
                    {currentPersona.id === 'nori' && window.neonSoulDesktop?.noriPage && (
                      <div className="nori-notebook">
                        <button type="button" onClick={() => { setMobilePane('chat'); diaryRef.current?.() }}>
                          <BookOpen size={16} />{locale === 'zh' ? '问她借日记' : 'Ask about her diary'}
                        </button>
                        <button type="button" onClick={async () => {
                          setFolderError(false)
                          try { await window.neonSoulDesktop!.openNoriFolder!() }
                          catch { setFolderError(true) }
                        }}>
                          <FolderOpen size={16} />{locale === 'zh' ? 'Nori 的文件夹' : 'Nori’s folder'}
                        </button>
                        {folderError && <small role="alert">{locale === 'zh' ? '无法打开文件夹，请检查本机目录权限。' : 'Cannot open the folder. Check local permissions.'}</small>}
                      </div>
                    )}
                    {(currentPersona.id !== 'nori' || showScores) && <div className="sync-readout affinity-readout">
                      <div><span>{t('neuralSync')}</span><strong>{affinity}<small>%</small></strong></div>
                      <div
                        className="soul-link-nodes"
                        role="meter"
                        aria-label={t('neuralSync')}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={affinity}
                        aria-valuetext={`${affinity}% · ${soulLinkLabel(locale, getSoulLinkProfile(affinity, currentPersona.id).stage)}`}
                      >
                        {Array.from({ length: 6 }, (_, index) => (
                          <span aria-hidden="true" className={index < Math.ceil(affinity / 100 * 6) ? 'active' : ''} key={index} />
                        ))}
                      </div>
                      <div className="sync-foot">
                        <span><Activity size={13} /> {soulLinkLabel(locale, getSoulLinkProfile(affinity, currentPersona.id).stage)}</span>
                        <span>{currentPersona.id === 'nori' ? (locale === 'zh' ? '陪伴积累信任，兑现约定加深羁绊' : 'Build trust through shared moments and kept promises') : t('affinityHint')}</span>
                      </div>
                    </div>}
                    {currentPersona.id === 'nori' && showScores && (
                      <div className="lewdness-readout" title={t('lewdnessHint')}>
                        <div className="lewdness-heading">
                          <span>{t('lewdness')}</span>
                          <strong>{lewdness}<small>%</small></strong>
                        </div>
                        <div
                          className="lewdness-track"
                          role="progressbar"
                          aria-label={t('lewdness')}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={lewdness}
                          aria-valuetext={`${lewdness}% · ${t('lewdnessHint')}`}
                        >
                          <span style={{ width: `${lewdness}%` }} />
                        </div>
                      </div>
                    )}
                    <div className="construct-stats">
                      <span><i>{t('visualProfile')}</i><b>{themeLabel(locale, currentPersona.theme)}</b></span>
                      <span><i>{t('memoryState')}</i><b>{t('unsealed')}</b></span>
                    </div>
                  </div>
                </div>
                <div className="construct-card-footer"><span><Radio size={15} /> {t('hologramActive')}</span><span>{t('neuralLatency')} 24MS <span className="latency-bars">▂▄▆</span></span></div>
              </div>
              <TerminalWindow locale={locale} diaryRef={diaryRef} />
            </div>

            <details className="system-drawer">
              <summary><Cpu size={14} /> {locale === 'zh' ? '状态与日志' : 'Status & logs'}</summary>
              <aside className="intel-column">
              <div className="intel-panel">
                <div className="panel-heading"><span><Cpu size={16} /> {t('systemStatus')}</span><span className="panel-live">{t('live')}</span></div>
                <div className="status-row"><span>{t('memoryIntegrity')}</span><strong>94.8%</strong></div>
                <div className="micro-meter"><span style={{ width: '94.8%' }} /></div>
                <div className="status-row"><span>{t('neuralLatency')}</span><strong>24 <small>MS</small></strong></div>
                <div className="micro-meter"><span style={{ width: '35%' }} /></div>
                <div className="status-row"><span>{t('encryption')}</span><strong><Shield size={15} /> AES-256</strong></div>
              </div>
              <div className="intel-panel log-panel">
                <div className="panel-heading"><span><Database size={16} /> {t('systemLog')}</span><AudioLines size={16} /></div>
                <ul className="log-list">
                  {systemLogs.filter(log => showScores || !/^(AFFINITY|SOUL_LINK)/.test(log)).slice(0, 5).map((log, index) => (
                    <li key={`${log}-${index}`}><span className="log-time">03:42</span><span className={index === 0 ? 'log-current' : ''}>{systemLogLabel(locale, log)}</span></li>
                  ))}
                </ul>
                <button className="view-logs" type="button">{t('viewMemoryLog')} <span>↗</span></button>
              </div>
              <div className="ambient-card">
                <div className="ambient-orb"><div /><div /><div /></div>
                <span className="section-kicker">{t('ambientSignal')}</span>
                <strong>{currentPersona.theme === 'fantasy' ? t('astralDrift') : currentPersona.theme === 'horror' ? t('darkMatter') : t('nightCityRain')}</strong>
                <span className="ambient-caption">{t('adaptiveAudio')}</span>
              </div>
              <button className="help-link" type="button"><CircleHelp size={15} /> {t('terminalGuide')} <span>↗</span></button>
              </aside>
            </details>
          </div>
          <footer className="stage-footer">
            <span><span className="footer-status" /> {t('allNominal')}</span>
            <span>NEON_SOUL <span className="footer-slash">/</span> {t('build')}</span>
            <span>{t('localInstance')} <span className="footer-slash">·</span> <b>{t('safeMode')}</b></span>
          </footer>
        </section>
      </div>
      {isInjectorOpen && <PersonaInjector locale={locale} onClose={() => setIsInjectorOpen(false)} />}
      {isSettingsOpen && <DeepSeekSettings locale={locale} onClose={() => setIsSettingsOpen(false)} onManageMemory={() => {
        setIsSettingsOpen(false)
        setIsMemorySettingsOpen(true)
      }} />}
      {isMemorySettingsOpen && <MemorySettings locale={locale} onClose={() => setIsMemorySettingsOpen(false)} />}
    </main>
  )
}

export default App
