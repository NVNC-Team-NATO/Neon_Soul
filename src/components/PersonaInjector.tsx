import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { FileUp, ImagePlus, X } from 'lucide-react'
import { usePersonaStore } from '../store/usePersonaStore'
import { translate, type Locale } from '../i18n'
import { desktop } from '../desktop'

interface PersonaInjectorProps {
  locale: Locale
  onClose: () => void
}

export function PersonaInjector({ locale, onClose }: PersonaInjectorProps) {
  const [rawPrompt, setRawPrompt] = useState('')
  const [portraitUrl, setPortraitUrl] = useState<string>()
  const portraitInjectedRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const injectData = usePersonaStore((state) => state.injectData)
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key)

  useEffect(
    () => () => {
      if (portraitUrl && !portraitInjectedRef.current) URL.revokeObjectURL(portraitUrl)
    },
    [portraitUrl],
  )

  const submitInjection = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    injectData(rawPrompt, portraitUrl)
    portraitInjectedRef.current = true
    onClose()
  }

  const mapPortrait = (event: ChangeEvent<HTMLInputElement>) => {
    const image = event.target.files?.[0]
    if (!image) return
    if (!image.type.startsWith('image/')) {
      window.alert(t('imageOnly'))
      return
    }

    if (image.size > 5 * 1024 * 1024) {
      window.alert(t('imageTooLarge'))
      event.target.value = ''
      return
    }
    setPortraitUrl((currentUrl) => {
      if (currentUrl) URL.revokeObjectURL(currentUrl)
      return URL.createObjectURL(image)
    })
    event.target.value = ''
  }

  const chooseDesktopPortrait = async () => {
    const selectedImage = await desktop.chooseImage()
    if (selectedImage) {
      setPortraitUrl((currentUrl) => {
        if (currentUrl?.startsWith('blob:')) URL.revokeObjectURL(currentUrl)
        return selectedImage
      })
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="injector-modal" aria-labelledby="injector-title" role="dialog" aria-modal="true">
        <header className="modal-header">
          <div>
            <div className="section-kicker">{t('unregisteredMemory')}</div>
            <h2 id="injector-title">{t('injectTitle')}</h2>
          </div>
          <button aria-label={t('closeInjector')} className="icon-button" onClick={onClose} type="button">
            <X size={16} />
          </button>
        </header>
        <p className="modal-copy">{t('injectDescription')}</p>
        <form onSubmit={submitInjection}>
          <div className="prompt-fields">
            <label htmlFor="persona-prompt">{t('promptLabel')}</label>
            <textarea
              autoFocus
              id="persona-prompt"
              onChange={(event) => setRawPrompt(event.target.value)}
              placeholder={t('promptPlaceholder')}
              required
              rows={7}
              value={rawPrompt}
            />
            <span className="field-hint">{t('promptTip')}</span>
          </div>
          <div className="modal-actions">
            <input
              accept="image/*"
              aria-label={t('mapPortrait')}
              className="visually-hidden"
              onChange={mapPortrait}
              ref={fileInputRef}
              type="file"
            />
            <button className="secondary-button" onClick={() => void (desktop.isElectron ? chooseDesktopPortrait() : fileInputRef.current?.click())} type="button">
              <ImagePlus size={17} /> {t('mapPortrait')}
            </button>
            <button className="primary-button" disabled={!rawPrompt.trim()} type="submit">
              <FileUp size={17} /> {t('injectMemory')}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
