import { useEffect, useRef, useState } from 'react'
import { Hand, RotateCcw } from 'lucide-react'
import type { Locale } from '../i18n'
import { usePersonaStore } from '../store/usePersonaStore'
import { Live2DEngine, createPhysicsPlugin, type Live2DModel } from '../live2d/engine.js'
import { ARGNORI_EXPRESSIONS, isExpressionName } from '../live2d/expressions'
import { ExpressionManager, type ExpressionSnapshot } from '../live2d/expression-manager'
import { loadCubismCore } from '../live2d/load-core'
import { HeadPat } from '../live2d/head-pat'
import { createHeadPatPlugin } from '../live2d/head-pat-plugin'
import { bindHeadPat } from '../live2d/bind-head-pat'
import './ARGNoriAvatar.css'

export function ARGNoriAvatar({ locale }: { locale: Locale }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const patRef = useRef<HTMLButtonElement>(null)
  const managerRef = useRef<ExpressionManager | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [expression, setExpression] = useState<ExpressionSnapshot>({ expression: '00_Default', mode: 'automatic' })
  const [pats, setPats] = useState(0)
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
    const gesture = new HeadPat()
    const manager = new ExpressionManager((next) => {
      setExpression(next)
      model?.setExpression(next.expression)
      gesture.enabled = next.expression !== 'Sleep'
      if (model) {
        const step = { group: 'Idle', index: next.expression === 'Sleep' ? 1 : 0, loop: true }
        model.setIdleSequence(step)
        model.startMotion({ steps: step })
      }
    })
    managerRef.current = manager
    setExpression(manager.snapshot())
    // Seeded/imported history stays silent; only newly appended replies animate.
    const unsubscribe = usePersonaStore.subscribe((state, previous) => {
      if (state.messages === previous.messages) return
      const previousLast = previous.messages.at(-1)?.id
      const position = previousLast ? state.messages.findIndex(({ id }) => id === previousLast) : -1
      if (previousLast && position < 0) { manager.reset(); return }
      for (const message of state.messages.slice(position + 1)) {
        if (message.sender === 'construct') {
          manager.request(isExpressionName(message.expression) ? message.expression : '00_Default')
        }
      }
    })
    setStatus('loading')
    void loadCubismCore().then(async () => {
      if (disposed) return
      engine = Live2DEngine.create({ baseUrl: import.meta.env.BASE_URL, logging: 'error' })
      const session = engine.createSession({
        canvas,
        render: { maxResolution: 1440, maxFps: 30 },
        camera: { viewScale: 1.08, offsetY: -0.08 },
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
      model.setIdleSequence({ group: 'Idle', index: initialExpression === 'Sleep' ? 1 : 0, loop: true })
      session.start()
      removePat = bindHeadPat(surface, canvas, model, gesture, () => {
        manager.headPat()
        setPats((count) => count + 1)
      })
      visibility = () => {
        if (document.hidden) { session.stop(); gesture.end() }
        else session.start()
      }
      document.addEventListener('visibilitychange', visibility)
      setStatus('ready')
    }).catch((error: unknown) => {
      if (disposed) return
      console.error('ARGNori model failed to load:', error)
      removePat?.()
      engine?.dispose()
      model = null
      setStatus('error')
    })
    return () => {
      disposed = true
      unsubscribe()
      manager.dispose()
      managerRef.current = null
      removePat?.()
      if (visibility) document.removeEventListener('visibilitychange', visibility)
      model = null
      engine?.dispose()
    }
  }, [attempt])

  const active = ARGNORI_EXPRESSIONS.find(({ name }) => name === expression.expression)!
  const label = chinese ? active.zh : active.en

  return (
    <div className="argnori-avatar" data-model="argnori" data-status={status} data-expression={expression.expression} data-mode={expression.mode}>
      <div className="argnori-stage">
        <div className="argnori-halo" aria-hidden="true" />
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
        <span className="argnori-model-badge">Nori <span>LIVE2D</span></span>
        {status !== 'ready' && (
          <div className="argnori-loading" role={status === 'error' ? 'alert' : 'status'}>
            <span>{status === 'error'
              ? chinese ? '角色加载失败' : 'Unable to load character'
              : chinese ? 'Nori 正在醒来…' : 'Nori is waking up…'}</span>
            {status === 'error' && <button type="button" onClick={() => setAttempt((count) => count + 1)}>{chinese ? '重试' : 'Retry'}</button>}
          </div>
        )}
      </div>
      <div className="argnori-controls">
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
      </div>
    </div>
  )
}
