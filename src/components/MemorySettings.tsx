import { NoriMemory } from './NoriMemory'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { AlertCircle, Check, Database, LoaderCircle, Trash2, X } from 'lucide-react'
import { desktop, type PersistedMemoryState } from '../desktop'
import type { Locale } from '../i18n'
import { usePersonaStore } from '../store/usePersonaStore'
import './MemorySettings.css'

interface MemorySettingsProps {
  locale: Locale
  onClose: () => void
}

type MemoryScope = 'current' | 'all'
type ClearStep = 'choose' | 'confirm' | 'saving' | 'saved' | 'error'

function memorySnapshot(): PersistedMemoryState {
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

export function MemorySettings({ locale, onClose }: MemorySettingsProps) {
  const chinese = locale === 'zh'
  const currentPersona = usePersonaStore((state) => state.currentPersona)
  const personaCount = usePersonaStore((state) => state.personas.length)
  const dialogRef = useRef<HTMLElement>(null)
  const busyRef = useRef(false)
  const pendingSave = useRef<PersistedMemoryState | null>(null)
  const [scope, setScope] = useState<MemoryScope>('current')
  const [step, setStep] = useState<ClearStep>('choose')
  const [target, setTarget] = useState({ id: currentPersona.id, name: currentPersona.name })
  const [error, setError] = useState('')
  const busy = step === 'saving'
  const locked = busy || step === 'saved' || step === 'error'
  const targetLabel = scope === 'current' ? target.name : chinese ? '全部角色' : 'all personas'

  useEffect(() => {
    const previous = document.activeElement
    dialogRef.current?.focus({ preventScroll: true })
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])

  const close = () => { if (!busyRef.current) onClose() }
  const keyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'Tab') {
      const controls = dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), summary, input:not(:disabled)')
      if (!controls?.length) { event.preventDefault(); return }
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
        event.preventDefault(); last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus()
      }
    }
  }

  const prepareClear = () => {
    const persona = usePersonaStore.getState().currentPersona
    setTarget({ id: persona.id, name: persona.name })
    setError('')
    setStep('confirm')
  }

  const confirmClear = async () => {
    if (busyRef.current || (step !== 'confirm' && step !== 'error')) return
    if (step === 'confirm' && scope === 'current' && usePersonaStore.getState().currentPersona.id !== target.id) {
      setError(chinese ? '当前角色已切换，请重新选择并确认。' : 'The current persona changed. Please review and confirm again.')
      setStep('choose')
      return
    }
    busyRef.current = true
    setStep('saving')
    setError('')
    try {
      if (!pendingSave.current) {
        window.dispatchEvent(new Event('neon-soul-before-view-change'))
        usePersonaStore.getState().clearMemory(scope)
        pendingSave.current = memorySnapshot()
      }
      const result = await desktop.save(pendingSave.current)
      if (!result.saved) throw new Error(chinese ? '未能确认记忆已保存。' : 'The memory change could not be saved.')
      pendingSave.current = null
      setStep('saved')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : chinese ? '记忆保存失败，请重试。' : 'Saving failed. Please retry.')
      setStep('error')
    } finally { busyRef.current = false }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}>
      <section className="injector-modal memory-settings-modal" role="dialog" aria-modal="true" aria-labelledby="memory-settings-title" aria-describedby="memory-settings-description" tabIndex={-1} ref={dialogRef} onKeyDown={keyDown}>
        <header className="modal-header">
          <div>
            <div className="section-kicker"><Database size={15} /> {chinese ? '本地记忆管理' : 'LOCAL MEMORY'}</div>
            <h2 id="memory-settings-title">{chinese ? '记忆与聊天历史' : 'Memory and chat history'}</h2>
          </div>
          <button className="icon-button" type="button" aria-label={chinese ? '关闭记忆管理' : 'Close memory settings'} disabled={busy} onClick={close}><X size={19} /></button>
        </header>
        {currentPersona.id === 'nori' && step === 'choose' && <NoriMemory zh={chinese} />}
        <p className="modal-copy" id="memory-settings-description">{chinese ? '选择清除范围，下一步会再次确认。此操作无法撤销。' : 'Choose what to clear, then review the confirmation. This cannot be undone.'}</p>
        <div className="memory-scope-options" role="group" aria-label={chinese ? '清除范围' : 'Clear scope'}>
          <button className="memory-scope-option" type="button" data-memory-scope="current" aria-pressed={scope === 'current'} disabled={locked} onClick={() => { setScope('current'); setStep('choose'); setError('') }}>
            <span>{chinese ? '当前角色' : 'Current persona'}</span><strong>{currentPersona.name}</strong><small>{chinese ? '其他角色的记忆不受影响' : 'Other personas keep their memory'}</small>
          </button>
          <button className="memory-scope-option" type="button" data-memory-scope="all" aria-pressed={scope === 'all'} disabled={locked} onClick={() => { setScope('all'); setStep('choose'); setError('') }}>
            <span>{chinese ? '全部角色' : 'All personas'}</span><strong>{chinese ? `${personaCount} 个角色` : `${personaCount} personas`}</strong><small>{chinese ? '清除整个记忆库的对话记录' : 'Clear conversations across the vault'}</small>
          </button>
        </div>
        <ul className="memory-clear-details">
          {(scope === 'all' || currentPersona.id === 'nori') && desktop.isElectron && <li>{chinese ? 'Nori 将忘记旧日记。已保存的 TXT 文件会保留在本机。' : 'Nori will forget her old pages. Saved TXT files stay on this computer.'}</li>}
          <li>{chinese ? '删除所选范围的聊天历史和对话上下文。' : 'Delete chat history and conversation context in the selected scope.'}</li>
          <li>{chinese ? '神经同步率与 Lewdness 重置为 0%。' : 'Reset neural synchronization and Lewdness to 0%.'}</li>
          <li>{chinese ? '保留角色、人设、角色形象与 API 设置。' : 'Keep personas, character settings, avatars, and API settings.'}</li>
        </ul>
        {step === 'confirm' && <div className="memory-clear-confirmation" role="status">
          <AlertCircle size={18} /><div><strong>{chinese ? `确认清除「${targetLabel}」？` : `Clear memory for ${targetLabel}?`}</strong><p>{chinese ? '确认后将立即删除上述记录并保存到本地。' : 'Confirm to delete the records listed above and save the change locally.'}</p></div>
        </div>}
        {error && <div className="memory-clear-feedback memory-clear-error" role="alert"><AlertCircle size={17} /><div><strong>{error}</strong>{step === 'error' && <p>{chinese ? '尚未确认保存成功。请重试保存，避免重新打开应用后恢复旧记录。' : 'Saving is not confirmed. Retry to prevent old records from returning when the app reopens.'}</p>}</div></div>}
        {step === 'saved' && <div className="memory-clear-feedback memory-clear-success" role="status"><Check size={17} /><span>{chinese ? `「${targetLabel}」的聊天历史已删除，神经同步率与 Lewdness 已重置为 0% 并保存。` : `Chat history for ${targetLabel} has been deleted. Neural synchronization and Lewdness are reset to 0% and saved.`}</span></div>}
        <div className="modal-actions memory-clear-actions">
          {step === 'saved'
            ? <button className="secondary-button" type="button" onClick={close}>{chinese ? '完成' : 'Done'}</button>
            : <>
              <button className="secondary-button" type="button" disabled={busy} onClick={step === 'confirm' ? () => setStep('choose') : close}>{step === 'confirm' ? chinese ? '取消清除' : 'Cancel clearing' : chinese ? '关闭' : 'Close'}</button>
              {step === 'choose'
                ? <button className="memory-clear-button" type="button" onClick={prepareClear}><Trash2 size={16} />{chinese ? '继续清除…' : 'Continue…'}</button>
                : <button className="memory-clear-button" type="button" disabled={busy} onClick={() => void confirmClear()}>{busy ? <LoaderCircle className="agent-spinner" size={16} /> : <Trash2 size={16} />}{busy ? chinese ? '正在保存…' : 'Saving…' : step === 'error' ? chinese ? '重试保存' : 'Retry saving' : chinese ? '确认清除' : 'Confirm clear'}</button>}
            </>}
        </div>
      </section>
    </div>
  )
}
