import { useEffect, useRef, useState } from 'react'
import { Hand, RotateCcw } from 'lucide-react'
import type { Locale } from '../i18n'
import { usePersonaStore } from '../store/usePersonaStore'
import { Live2DEngine, createPhysicsPlugin, type Live2DModel } from '../live2d/engine.js'
import { ARGNORI_EXPRESSIONS, isExpressionName } from '../live2d/expressions'
import type { ExpressionSnapshot } from '../live2d/expression-manager'
import { getNoriExpressionRuntime, type NoriExpressionRuntime } from '../live2d/nori-expression-runtime'
import { loadCubismCore } from '../live2d/load-core'
import { HeadPat } from '../live2d/head-pat'
import { createHeadPatPlugin } from '../live2d/head-pat-plugin'
import { bindHeadPat } from '../live2d/bind-head-pat'
import { appendedConstructReplies, ReplyMotionController, type ReplyMotionName } from '../live2d/reply-motions'
import './ARGNoriAvatar.css'

interface ARGNoriAvatarProps {
  locale: Locale
  presentation?: 'panel' | 'pet' | 'head'
}

export function ARGNoriAvatar({ locale, presentation = 'panel' }: ARGNoriAvatarProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const patRef = useRef<HTMLButtonElement>(null)
  const managerRef = useRef<NoriExpressionRuntime | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [expression, setExpression] = useState<ExpressionSnapshot>({ expression: '00_Default', mode: 'automatic' })
  const [pats, setPats] = useState(0)
  const [motion, setMotion] = useState<ReplyMotionName | null>(null)
  const chinese = locale === 'zh'

  useEffect(() => {
    const canvas = canvasRef.current
    const surface = patRef.current
    if (!canvas || !surface) return
    let disposed = false
    let engine: Live2DEngine | undefined
    let model: Live2DModel | null = null
    let removePat: (() => void) | undefined
    let visibility: (() => void) | undefined
    let removePresentation: (() => void) | undefined
    const gesture = new HeadPat()
    const motions = new ReplyMotionController((next) => { if (!disposed) setMotion(next) })
    setMotion(null)
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const reducedMotionChanged = () => motions.setReducedMotion(reducedMotion.matches)
    reducedMotionChanged()
    reducedMotion.addEventListener('change', reducedMotionChanged)
    const manager = getNoriExpressionRuntime()
    const applyExpression = (next: ExpressionSnapshot) => {
      if (disposed) return
      setExpression(next)
      model?.setExpression(next.expression)
      gesture.enabled = next.expression !== 'Sleep'
      motions.updateExpression(next)
    }
    const unsubscribeExpression = manager.subscribe(applyExpression)
    managerRef.current = manager
    applyExpression(manager.snapshot())
    // Seeded/imported history stays silent; only newly appended replies animate.
    const unsubscribe = usePersonaStore.subscribe((state, previous) => {
      const replacedHistory = state.personas !== previous.personas ||
        state.conversationRevision !== previous.conversationRevision ||
        state.currentPersona.id !== previous.currentPersona.id ||
        previous.messages.some((message, index) => state.messages[index]?.id !== message.id)
      if (replacedHistory) { motions.cancel(); return }
      if (state.messages === previous.messages) return
      for (const message of appendedConstructReplies(state.messages, previous.messages)) {
        if (message.personaId !== 'nori' && message.personaId !== 'argnori') continue
        const replyExpression = isExpressionName(message.expression) ? message.expression : '00_Default'
        motions.request(message.motion, replyExpression)
      }
    })
    let patPointer: number | null = null
    let patKeyboard = false
    const syncPatPriority = () => motions.setHeadPatActive(patPointer !== null || patKeyboard)
    const patPointerStart = (event: PointerEvent) => {
      if (surface.disabled || event.button !== 0 || patPointer !== null) return
      patPointer = event.pointerId
      syncPatPriority()
    }
    const patPointerEnd = (event: PointerEvent) => {
      if (event.pointerId !== patPointer) return
      patPointer = null
      syncPatPriority()
    }
    const patKeyStart = (event: KeyboardEvent) => {
      if (surface.disabled || (event.code !== 'Space' && event.key !== ' ')) return
      patKeyboard = true
      syncPatPriority()
    }
    const patKeyEnd = (event: KeyboardEvent) => {
      if (event.code !== 'Space' && event.key !== ' ') return
      patKeyboard = false
      syncPatPriority()
    }
    const clearPatPriority = () => {
      patPointer = null
      patKeyboard = false
      syncPatPriority()
    }
    surface.addEventListener('pointerdown', patPointerStart, true)
    window.addEventListener('pointerup', patPointerEnd)
    window.addEventListener('pointercancel', patPointerEnd)
    surface.addEventListener('lostpointercapture', patPointerEnd)
    surface.addEventListener('keydown', patKeyStart, true)
    window.addEventListener('keyup', patKeyEnd)
    surface.addEventListener('blur', clearPatPriority)
    window.addEventListener('blur', clearPatPriority)
    setStatus('loading')
    void loadCubismCore().then(async () => {
      if (disposed) return
      engine = Live2DEngine.create({ baseUrl: import.meta.env.BASE_URL, logging: 'error' })
      const session = engine.createSession({
        canvas,
        render: { maxResolution: presentation === 'head' ? 640 : 1440, maxFps: 30 },
        camera: presentation === 'head' ? { viewScale: 1 } : { viewScale: 1.08, offsetY: -0.08 },
        input: { enableDrag: false, enableTap: false },
        plugins: [createPhysicsPlugin(), createHeadPatPlugin(gesture)],
      })
      model = await session.loadModel({
        dir: `${import.meta.env.BASE_URL}ARGNori_web/`,
        modelJson: 'ARGNori.model3.json',
      })
      if (disposed) return
      const initialExpression = manager.snapshot().expression
      model.setExpression(initialExpression)
      gesture.enabled = initialExpression !== 'Sleep'
      motions.attach(model)
      session.start()
      if (presentation === 'head') {
        let frame = 0
        // Reframe the live hair/face and top ribbon, excluding the long side locks.
        // The projection stays uniform; the container clips the rest of the model.
        const focusHead = () => {
          cancelAnimationFrame(frame)
          session.updateCameraScale(1)
          session.updateCameraOffsets(0, 0)
          const previousFrames = session.framesRendered
          const fit = () => {
            if (disposed || !model) return
            if (session.framesRendered <= previousFrames) {
              frame = requestAnimationFrame(fit)
              return
            }
            const bounds = model.getPartsBounds(['Part3', 'Part5'])
            const rect = canvas.getBoundingClientRect()
            if (!bounds || rect.width <= 0 || rect.height <= 0) return
            const topLeft = model.modelToCanvasUV(bounds.left, bounds.top)
            const bottomRight = model.modelToCanvasUV(bounds.right, bounds.bottom)
            if (!topLeft || !bottomRight) return
            const width = Math.abs(bottomRight.u - topLeft.u)
            const height = Math.abs(bottomRight.v - topLeft.v)
            if (![width, height].every((value) => Number.isFinite(value) && value > 0)) return
            const core = model.model as (NonNullable<Live2DModel['model']> & { getCanvasWidth?(): number }) | null
            const widthFit = (core?.getCanvasWidth?.() ?? 0) > 1 && rect.width < rect.height
            const projectionX = widthFit ? 1 : rect.height / rect.width
            const projectionY = widthFit ? rect.width / rect.height : 1
            session.updateCameraOffsets(
              -(topLeft.u + bottomRight.u - 1) / projectionX,
              -(1 - topLeft.v - bottomRight.v) / projectionY,
            )
            session.updateCameraScale(Math.min(0.86 / width, 0.9 / height))
          }
          frame = requestAnimationFrame(fit)
        }
        const observer = new ResizeObserver(focusHead)
        observer.observe(canvas)
        focusHead()
        removePresentation = () => {
          observer.disconnect()
          cancelAnimationFrame(frame)
        }
      }
      removePat = bindHeadPat(surface, canvas, model, gesture, () => {
        manager.headPat()
        setPats((count) => count + 1)
      })
      visibility = () => {
        if (document.hidden) { motions.cancel(); clearPatPriority(); session.stop(); gesture.end() }
        else session.start()
      }
      document.addEventListener('visibilitychange', visibility)
      setStatus('ready')
    }).catch((error: unknown) => {
      if (disposed) return
      console.error('ARGNori model failed to load:', error)
      removePat?.()
      removePresentation?.()
      motions.dispose()
      engine?.dispose()
      model = null
      setStatus('error')
    })
    return () => {
      disposed = true
      unsubscribe()
      motions.dispose()
      unsubscribeExpression()
      managerRef.current = null
      removePat?.()
      removePresentation?.()
      reducedMotion.removeEventListener('change', reducedMotionChanged)
      surface.removeEventListener('pointerdown', patPointerStart, true)
      window.removeEventListener('pointerup', patPointerEnd)
      window.removeEventListener('pointercancel', patPointerEnd)
      surface.removeEventListener('lostpointercapture', patPointerEnd)
      surface.removeEventListener('keydown', patKeyStart, true)
      window.removeEventListener('keyup', patKeyEnd)
      surface.removeEventListener('blur', clearPatPriority)
      window.removeEventListener('blur', clearPatPriority)
      if (visibility) document.removeEventListener('visibilitychange', visibility)
      model = null
      engine?.dispose()
    }
  }, [attempt, presentation])

  const active = ARGNORI_EXPRESSIONS.find(({ name }) => name === expression.expression)!
  const label = chinese ? active.zh : active.en

  return (
    <div className={`argnori-avatar argnori-avatar--${presentation}`} data-presentation={presentation} data-model="argnori" data-status={status} data-expression={expression.expression} data-mode={expression.mode} data-motion={motion ?? 'idle'}>
      <div className="argnori-stage">
        {presentation === 'panel' && <div className="argnori-halo" aria-hidden="true" />}
        <canvas ref={canvasRef} aria-label={chinese ? 'Nori 动态角色' : 'Nori animated character'} role="img" />
        <button
          aria-label={chinese ? '摸摸 Nori 的头' : "Pat Nori's head"}
          className="argnori-pat-surface"
          disabled={status !== 'ready' || expression.expression === 'Sleep'}
          ref={patRef}
          title={chinese ? '按住头部左右拖动，或聚焦后按住空格' : 'Hold and stroke left/right, or focus and hold Space'}
          type="button"
        />
        {pats > 0 && <span className="argnori-pat-burst" key={pats} aria-hidden="true">♡ ✧ ♡</span>}
        {presentation === 'panel' && <span className="argnori-model-badge">Nori <span>LIVE2D</span></span>}
        {status !== 'ready' && (
          <div className="argnori-loading" role={status === 'error' ? 'alert' : 'status'}>
            <span>{status === 'error'
              ? chinese ? '角色加载失败' : 'Unable to load character'
              : chinese ? 'Nori 正在醒来…' : 'Nori is waking up…'}</span>
            {status === 'error' && <button type="button" onClick={() => setAttempt((count) => count + 1)}>{chinese ? '重试' : 'Retry'}</button>}
          </div>
        )}
      </div>
      {presentation === 'panel' && <><div className="argnori-controls">
        <label>
          <span>{chinese ? '表情' : 'Expression'}</span>
          <select
            aria-label={chinese ? 'Nori 表情' : 'Nori expression'}
            disabled={status !== 'ready'}
            value={expression.mode === 'manual' ? expression.expression : 'automatic'}
            onChange={(event) => managerRef.current?.select(isExpressionName(event.target.value) ? event.target.value : null)}
          >
            <option value="automatic">{chinese ? '自动 · 跟随对话' : 'Auto · follow conversation'}</option>
            {ARGNORI_EXPRESSIONS.map((item) => <option key={item.name} value={item.name}>{chinese ? item.zh : item.en}</option>)}
          </select>
        </label>
        <button
          aria-label={chinese ? '恢复自动表情' : 'Reset to automatic expression'}
          disabled={status !== 'ready'}
          onClick={() => managerRef.current?.reset()}
          title={chinese ? '恢复自动表情' : 'Reset to automatic expression'}
          type="button"
        ><RotateCcw size={14} /></button>
      </div>
      <div className="argnori-interaction-hint">
        <Hand size={12} aria-hidden="true" />
        <span>{expression.expression === 'Sleep'
          ? chinese ? '睡着了，换个表情再摸摸她吧' : 'Sleeping — choose another expression to pat her'
          : chinese ? '按住头部左右摸一摸' : 'Hold and stroke across her head'}</span>
        <span className="argnori-expression-label" aria-live="polite">{label}{pats > 0 ? ` · ♡ ${pats}` : ''}</span>
      </div></>}
    </div>
  )
}
