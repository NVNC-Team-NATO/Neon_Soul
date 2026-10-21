import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { clampPetPosition, isPetDragTarget, petCanvasPixel, type PetPoint } from '../desktop-pet-layout'
import type { Locale } from '../i18n'
import { TerminalWindow } from './TerminalWindow'
import './DesktopPet.css'

const PetAvatar = lazy(() => import('./ARGNoriAvatar').then((module) => ({ default: module.ARGNoriAvatar })))

interface DesktopPetProps {
  locale: Locale
  view: 'body' | 'chat' | 'preview'
  occluded?: boolean
  onExit: () => void | Promise<void>
}

interface DraggingPet {
  pointerId: number
  offset: PetPoint
}

function containsPoint(element: Element | null, point: PetPoint): boolean {
  if (!element) return false
  const bounds = element.getBoundingClientRect()
  return point.x >= bounds.left && point.x < bounds.right && point.y >= bounds.top && point.y < bounds.bottom
}

function hitsChat(chat: HTMLDivElement | null, point: PetPoint): boolean {
  const target = document.elementFromPoint(point.x, point.y)
  return target instanceof Element && Boolean(chat?.contains(target) &&
    target.closest('.message-body, .command-form, .agent-progress, .agent-error'))
}

function hitsModel(figure: HTMLDivElement | null, point: PetPoint): boolean {
  if (!figure || !containsPoint(figure, point)) return false
  const target = document.elementFromPoint(point.x, point.y)
  if (target && figure.contains(target) && target.closest('button, select, input, .argnori-pat-surface')) return true
  const canvas = figure.querySelector('canvas')
  if (!canvas || !containsPoint(canvas, point)) return false
  if (figure.querySelector('[data-status]')?.getAttribute('data-status') !== 'ready') return false
  const bounds = canvas.getBoundingClientRect()
  try {
    // The existing engine preserves its drawing buffer, so transparent pixels can pass through.
    const gl = canvas.getContext('webgl')
    if (gl && !gl.isContextLost() && gl.getParameter(gl.FRAMEBUFFER_BINDING) === null) {
      const pixel = new Uint8Array(4)
      const coordinate = petCanvasPixel(point, bounds, canvas)
      if (!coordinate) return false
      gl.readPixels(coordinate.x, coordinate.y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      return pixel[3] > 10
    }
  } catch { /* An unavailable graphics context can use the conservative model bounds below. */ }
  return point.x >= bounds.left + bounds.width * .16 && point.x <= bounds.right - bounds.width * .16 &&
    point.y >= bounds.top + bounds.height * .02 && point.y <= bounds.bottom - bounds.height * .02
}

export function DesktopPet({ locale, view, occluded = false, onExit }: DesktopPetProps) {
  const figureRef = useRef<HTMLDivElement>(null)
  const chatRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuItemRef = useRef<HTMLButtonElement>(null)
  const miniHeadRef = useRef<HTMLDivElement>(null)
  const lastPointerRef = useRef<PetPoint | null>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const draggingRef = useRef<DraggingPet | null>(null)
  const [position, setPosition] = useState<PetPoint | null>(null)
  const [dragging, setDragging] = useState(false)
  const [menu, setMenu] = useState<PetPoint | null>(null)
  const chinese = locale === 'zh'
  const showBody = view !== 'chat' && !(view === 'preview' && occluded)
  const showChat = view !== 'body'
  const menuOpen = menu !== null

  const closeMenu = useCallback((restoreFocus = true) => {
    setMenu(null)
    if (restoreFocus && returnFocusRef.current?.isConnected) returnFocusRef.current.focus({ preventScroll: true })
  }, [])

  const openMenu = (point: PetPoint) => {
    lastPointerRef.current = point
    returnFocusRef.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : chatRef.current
    setMenu(clampPetPosition(point, { width: 230, height: 46 }, { width: window.innerWidth, height: window.innerHeight }))
  }

  const contextMenu = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    openMenu({ x: event.clientX, y: event.clientY })
  }

  const chatKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      const bounds = chatRef.current?.getBoundingClientRect()
      if (bounds) openMenu({ x: bounds.left + 16, y: bounds.bottom - 54 })
    }
  }

  useLayoutEffect(() => {
    if (!menu) return
    const bounds = menuRef.current?.getBoundingClientRect()
    if (!bounds) return
    const fitted = clampPetPosition(menu, bounds, { width: window.innerWidth, height: window.innerHeight })
    if (fitted.x !== menu.x || fitted.y !== menu.y) setMenu(fitted)
  }, [menu])

  useEffect(() => {
    if (!menuOpen) return
    menuItemRef.current?.focus({ preventScroll: true })
    const outside = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        const focusingAnotherControl = event.target instanceof Element && event.target.closest('button, input, select, textarea, a, [tabindex], [contenteditable="true"]')
        closeMenu(!focusingAnotherControl)
      }
    }
    const keyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault()
        closeMenu()
      } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault()
        menuItemRef.current?.focus()
      }
    }
    const resize = () => setMenu((current) => {
      const bounds = menuRef.current?.getBoundingClientRect()
      return current && bounds ? clampPetPosition(current, bounds, { width: window.innerWidth, height: window.innerHeight }) : current
    })
    const blur = () => closeMenu(false)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', keyDown)
    window.addEventListener('resize', resize)
    window.addEventListener('blur', blur)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', keyDown)
      window.removeEventListener('resize', resize)
      window.removeEventListener('blur', blur)
    }
  }, [menuOpen, closeMenu])

  useEffect(() => {
    const bridge = window.neonSoulDesktop
    const setPassthrough = bridge?.setPetMousePassthrough
    if (view === 'preview' || !bridge?.isElectron || !setPassthrough) return
    let previous: boolean | undefined
    let pressed = false
    let buttons = 0
    let frame: number | undefined
    let readyTimer: ReturnType<typeof setTimeout> | undefined
    const apply = (ignore: boolean) => {
      if (previous === ignore) return
      previous = ignore
      void setPassthrough(ignore).catch(() => { /* The pet window may already be closing. */ })
    }
    const check = () => {
      frame = undefined
      if (menuOpen || pressed || draggingRef.current) { apply(false); return }
      // Do not intercept an unrelated desktop drag that began outside this pet window.
      if (buttons !== 0) return
      const point = lastPointerRef.current
      const hit = point && (view === 'body'
        ? hitsModel(figureRef.current, point)
        : hitsChat(chatRef.current, point) || hitsModel(miniHeadRef.current, point) || containsPoint(menuRef.current, point))
      apply(!hit)
    }
    const queue = () => { if (frame === undefined) frame = requestAnimationFrame(check) }
    const move = (event: globalThis.MouseEvent) => {
      lastPointerRef.current = { x: event.clientX, y: event.clientY }
      buttons = event.buttons
      queue()
    }
    const down = () => { pressed = true; apply(false) }
    const up = (event: globalThis.PointerEvent) => {
      pressed = false
      buttons = event.buttons
      lastPointerRef.current = { x: event.clientX, y: event.clientY }
      queue()
    }
    const blur = () => { pressed = false; buttons = 0; queue() }
    const observer = new MutationObserver(() => {
      clearTimeout(readyTimer)
      readyTimer = setTimeout(queue, 50)
    })
    if (figureRef.current) observer.observe(figureRef.current, { subtree: true, attributes: true, attributeFilter: ['data-status', 'disabled'] })
    check()
    window.addEventListener('mousemove', move)
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    window.addEventListener('blur', blur)
    window.addEventListener('resize', queue)
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      clearTimeout(readyTimer)
      observer.disconnect()
      window.removeEventListener('mousemove', move)
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      window.removeEventListener('blur', blur)
      window.removeEventListener('resize', queue)
      void setPassthrough(false).catch(() => { /* The pet window may already be closed. */ })
    }
  }, [view, menuOpen, occluded])

  useEffect(() => {
    if (view !== 'preview') return
    const fit = () => {
      const bounds = figureRef.current?.getBoundingClientRect()
      if (!bounds) return
      const chat = chatRef.current?.getBoundingClientRect()
      const stack = chat && window.innerWidth < bounds.width + chat.width + 48
      const initial = { x: 24, y: window.innerHeight - bounds.height - (stack ? chat.height + 40 : 24) }
      setPosition((current) => clampPetPosition(current ?? initial, bounds,
        { width: window.innerWidth, height: window.innerHeight }))
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [view, showBody])

  const stopDrag = () => {
    const pointer = draggingRef.current?.pointerId
    draggingRef.current = null
    setDragging(false)
    if (pointer !== undefined && figureRef.current?.hasPointerCapture(pointer)) figureRef.current.releasePointerCapture(pointer)
  }

  useEffect(() => {
    const cancel = () => {
      draggingRef.current = null
      setDragging(false)
    }
    window.addEventListener('blur', cancel)
    return () => window.removeEventListener('blur', cancel)
  }, [])

  useEffect(() => {
    if (!showBody) {
      draggingRef.current = null
      setDragging(false)
    }
  }, [showBody])

  const dragStart = (event: PointerEvent<HTMLDivElement>) => {
    if (view !== 'preview' || event.button !== 0 || draggingRef.current || !isPetDragTarget(event.target)) return
    const bounds = event.currentTarget.getBoundingClientRect()
    draggingRef.current = { pointerId: event.pointerId, offset: { x: event.clientX - bounds.left, y: event.clientY - bounds.top } }
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* A canceled or synthetic pointer cannot be captured. */ }
    setDragging(true)
    event.preventDefault()
  }

  const dragMove = (event: PointerEvent<HTMLDivElement>) => {
    const pointer = draggingRef.current
    if (!pointer || pointer.pointerId !== event.pointerId) return
    if ((event.buttons & 1) === 0) { stopDrag(); return }
    setPosition(clampPetPosition({ x: event.clientX - pointer.offset.x, y: event.clientY - pointer.offset.y },
      event.currentTarget.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }))
  }

  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (draggingRef.current?.pointerId === event.pointerId) stopDrag()
  }

  return (
    <main className={`desktop-pet desktop-pet-view-${view}`} data-pet-view={view} data-occluded={occluded} lang={chinese ? 'zh-CN' : 'en'}>
      {showBody && (
        <div
          className="desktop-pet-figure"
          data-dragging={dragging}
          ref={figureRef}
          style={view === 'preview' && position ? { left: position.x, top: position.y, bottom: 'auto' } : undefined}
          onPointerDownCapture={dragStart}
          onPointerMove={dragMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onLostPointerCapture={finishDrag}
          title={chinese ? '拖动身体移动 Nori；头部可以摸摸' : 'Drag her body to move Nori; stroke her head to pat her'}
        >
          <Suspense fallback={<span className="desktop-pet-loading">Nori…</span>}>
            <PetAvatar locale={locale} presentation="pet" />
          </Suspense>
        </div>
      )}
      {showChat && (
        <div className="desktop-pet-dock">
          <div
            className="desktop-pet-chat"
            ref={chatRef}
            tabIndex={0}
            aria-label={chinese ? 'Nori 桌宠聊天；右键返回正常页面' : 'Nori pet chat; right-click to return to normal view'}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? 'desktop-pet-menu' : undefined}
            onContextMenu={contextMenu}
            onKeyDown={chatKeyDown}
          >
            <TerminalWindow
              locale={locale}
              presentation="pet"
              composerAdornment={occluded && (
                <div className="desktop-pet-mini-head" ref={miniHeadRef} aria-label={chinese ? 'Nori 的头像' : 'Nori head portrait'}>
                  <Suspense fallback={null}><PetAvatar locale={locale} presentation="head" /></Suspense>
                </div>
              )}
            />
          </div>
        </div>
      )}
      {menu && (
        <div
          className="desktop-pet-menu"
          id="desktop-pet-menu"
          ref={menuRef}
          role="menu"
          aria-label={chinese ? '桌宠菜单' : 'Desktop pet menu'}
          style={{ left: menu.x, top: menu.y }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <button type="button" role="menuitem" ref={menuItemRef} onClick={() => { closeMenu(); void onExit() }}>
            {chinese ? '返回正常页面' : 'Return to normal view'}
          </button>
        </div>
      )}
    </main>
  )
}
