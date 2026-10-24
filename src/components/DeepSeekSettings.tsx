import { useEffect, useState, type FormEvent } from 'react'
import { AlertCircle, Check, Eye, EyeOff, KeyRound, LoaderCircle, Save, ShieldCheck, X } from 'lucide-react'
import { translate, type Locale } from '../i18n'
import './DeepSeekSettings.css'

interface DeepSeekSettingsProps {
  locale: Locale
  onClose: () => void
}

type RequestState = 'idle' | 'loading' | 'saving' | 'testing' | 'saved' | 'connected' | 'error'
const MODEL_PRESETS = [
  { id: 'deepseek-flash', label: 'DeepSeek Flash' },
  { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
] as const

const modelChoice = (model: string) => MODEL_PRESETS.some(({ id }) => id === model) ? model : 'custom'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const result: unknown = await response.json()
    if (isRecord(result) && typeof result.error === 'string') return result.error
  } catch {
    return fallback
  }
  return fallback
}

export function DeepSeekSettings({ locale, onClose }: DeepSeekSettingsProps) {
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState('deepseek-flash')
  const [selectedModel, setSelectedModel] = useState('deepseek-flash')
  const [savedModel, setSavedModel] = useState('deepseek-flash')
  const [configured, setConfigured] = useState(false)
  const [showApiKey, setShowApiKey] = useState(false)
  const [requestState, setRequestState] = useState<RequestState>('loading')
  const [errorMessage, setErrorMessage] = useState('')
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key)

  useEffect(() => {
    let active = true
    fetch('/api/settings/deepseek')
      .then(async (response) => {
        if (!response.ok) throw new Error(await readApiError(response, translate(locale, 'settingsRequestError')))
        const result: unknown = await response.json()
        if (!isRecord(result) || typeof result.configured !== 'boolean' || typeof result.model !== 'string') {
          throw new Error(translate(locale, 'settingsRequestError'))
        }
        if (!active) return
        setConfigured(result.configured)
        setModel(result.model)
        setSelectedModel(modelChoice(result.model))
        setSavedModel(result.model)
        setRequestState('idle')
      })
      .catch((error: unknown) => {
        if (!active) return
        setRequestState('error')
        setErrorMessage(error instanceof Error ? error.message : translate(locale, 'settingsRequestError'))
      })
    return () => { active = false }
  }, [locale])

  const saveSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setRequestState('saving')
    setErrorMessage('')
    try {
      const payload: { model: string; apiKey?: string } = { model: model.trim() }
      if (apiKey.trim()) payload.apiKey = apiKey.trim()
      const response = await fetch('/api/settings/deepseek', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!response.ok) throw new Error(await readApiError(response, t('settingsSaveError')))

      const result: unknown = await response.json()
      if (!isRecord(result) || typeof result.configured !== 'boolean' || typeof result.model !== 'string') {
        throw new Error(t('settingsSaveError'))
      }
      setConfigured(result.configured)
      setModel(result.model)
      setSelectedModel(modelChoice(result.model))
      setSavedModel(result.model)
      setApiKey('')
      setRequestState('saved')
      window.dispatchEvent(new CustomEvent('neon-soul-config-updated'))
    } catch (error) {
      setRequestState('error')
      setErrorMessage(error instanceof Error ? error.message : t('settingsSaveError'))
    }
  }

  const testConnection = async () => {
    setRequestState('testing')
    setErrorMessage('')
    try {
      const response = await fetch('/api/settings/deepseek/test', { method: 'POST' })
      if (!response.ok) throw new Error(await readApiError(response, t('connectionTestError')))
      const result: unknown = await response.json()
      if (!isRecord(result) || result.connected !== true || typeof result.model !== 'string') {
        throw new Error(t('connectionTestError'))
      }
      setModel(result.model)
      setSelectedModel(modelChoice(result.model))
      setSavedModel(result.model)
      setRequestState('connected')
    } catch (error) {
      setRequestState('error')
      setErrorMessage(error instanceof Error ? error.message : t('connectionTestError'))
    }
  }

  const isBusy = requestState === 'loading' || requestState === 'saving' || requestState === 'testing'
  const statusMessage = requestState === 'saved'
    ? t('settingsSaved')
    : requestState === 'connected'
      ? t('connectionSuccess')
      : errorMessage

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isBusy) onClose()
      }}
    >
      <section className="injector-modal settings-modal" aria-labelledby="deepseek-settings-title" role="dialog" aria-modal="true">
        <header className="modal-header">
          <div>
            <div className="section-kicker"><KeyRound size={15} /> {t('apiSettingsEyebrow')}</div>
            <h2 id="deepseek-settings-title">{t('apiSettingsTitle')}</h2>
          </div>
          <button
            aria-label={t('closeSettings')}
            className="icon-button"
            disabled={isBusy}
            onClick={onClose}
            type="button"
          >
            <X size={19} />
          </button>
        </header>
        <p className="modal-copy">{t('apiSettingsDescription')}</p>
        <form onSubmit={saveSettings}>
          <div className="prompt-fields">
            <label htmlFor="deepseek-api-key">{t('apiKeyLabel')}</label>
            <div className="secret-input-wrap">
              <input
                autoComplete="new-password"
                id="deepseek-api-key"
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={configured ? '••••••••••••••••••••' : t('apiKeyPlaceholder')}
                type={showApiKey ? 'text' : 'password'}
                value={apiKey}
              />
              <button
                aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                className="secret-toggle"
                onClick={() => setShowApiKey((visible) => !visible)}
                type="button"
              >
                {showApiKey ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {configured && <span className="field-hint">{t('apiKeyConfigured')}</span>}
            <label htmlFor="deepseek-model">{t('apiModelLabel')}</label>
            <select
              className="deepseek-model-select"
              disabled={isBusy}
              id="deepseek-model"
              onChange={(event) => {
                const next = event.target.value
                setSelectedModel(next)
                if (next !== 'custom') setModel(next)
                setRequestState('idle')
                setErrorMessage('')
              }}
              value={selectedModel}
            >
              {MODEL_PRESETS.map(({ id, label }) => <option key={id} value={id}>{label} · {id}</option>)}
              <option value="custom">{locale === 'zh' ? '自定义模型…' : 'Custom model…'}</option>
            </select>
            {selectedModel === 'custom' && <>
              <label htmlFor="deepseek-custom-model">{locale === 'zh' ? '自定义模型名' : 'Custom model ID'}</label>
              <input
                autoComplete="off"
                disabled={isBusy}
                id="deepseek-custom-model"
                maxLength={200}
                onChange={(event) => { setModel(event.target.value); setRequestState('idle'); setErrorMessage('') }}
                placeholder="provider/model-name"
                required
                value={model}
              />
            </>}
            <span className="field-hint">{locale === 'zh'
              ? '保存后用于后续回复；自定义模型名会原样保留。请先保存，再测试连接。'
              : 'Save to use this model for subsequent replies. Custom model IDs are preserved. Save before testing.'}</span>
          </div>
          <div className="settings-local-notice"><ShieldCheck size={15} /> {t('localOnlyNotice')}</div>
          {(statusMessage || requestState === 'saved' || requestState === 'connected') && (
            <div className={`settings-feedback ${requestState === 'error' ? 'feedback-error' : 'feedback-success'}`} role="status">
              {requestState === 'error' ? <AlertCircle size={16} /> : <Check size={16} />}
              <span>{statusMessage}</span>
            </div>
          )}
          <div className="modal-actions settings-actions">
            <button
              className="secondary-button"
              disabled={isBusy || !configured || model.trim() !== savedModel}
              onClick={testConnection}
              type="button"
            >
              {requestState === 'testing' ? <LoaderCircle className="agent-spinner" size={17} /> : <ShieldCheck size={17} />}
              {t('testConnection')}
            </button>
            <button className="primary-button" disabled={isBusy || !model.trim()} type="submit">
              {requestState === 'saving' || requestState === 'loading'
                ? <LoaderCircle className="agent-spinner" size={17} />
                : <Save size={17} />}
              {t('saveSettings')}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
