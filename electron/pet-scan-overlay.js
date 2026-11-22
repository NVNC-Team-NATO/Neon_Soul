const api = window.petScanOverlay
const surface = document.querySelector('.scan-surface')
const snapshot = document.querySelector('#snapshot')
const selection = document.querySelector('.scan-selection')
const crosshair = document.querySelector('.scan-crosshair')
const cancel = document.querySelector('#scan-cancel')
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const minimumSide = 4
let origin = null
let sweepTimer
let completed = false

if (new URLSearchParams(window.location.search).get('locale') === 'zh') {
  document.documentElement.lang = 'zh-CN'
  document.title = '扫描屏幕'
  surface.setAttribute('aria-label', '选择扫描区域')
  document.querySelector('#scan-hint').textContent = '拖动选择要扫描的区域'
  cancel.setAttribute('aria-label', '取消扫描')
}

function finish(result) {
  if (completed) return
  completed = true
  window.clearTimeout(sweepTimer)
  void api.finish(result).catch(() => {})
}

function point(event) {
  return {
    x: Math.max(0, Math.min(window.innerWidth, event.clientX)),
    y: Math.max(0, Math.min(window.innerHeight, event.clientY)),
  }
}

function drawSelection(end) {
  const left = Math.min(origin.x, end.x)
  const top = Math.min(origin.y, end.y)
  const right = Math.max(origin.x, end.x)
  const bottom = Math.max(origin.y, end.y)

  selection.style.left = `${left}px`
  selection.style.top = `${top}px`
  selection.style.width = `${right - left}px`
  selection.style.height = `${bottom - top}px`
  crosshair.style.left = `${end.x}px`
  crosshair.style.top = `${end.y}px`
  return { left, top, right, bottom }
}

function resetPointer(event) {
  if (origin?.pointerId !== event.pointerId) return
  origin = null
  surface.dataset.state = 'idle'
  selection.hidden = true
}

if (api) {
  async function initialize() {
    snapshot.src = await api.frame()
    await snapshot.decode()
    await api.ready()
  }

  cancel.addEventListener('click', () => finish(null))
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') finish(null)
  })

  surface.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || origin || completed || surface.dataset.state === 'scanning' || cancel.contains(event.target)) return
    event.preventDefault()
    origin = { ...point(event), pointerId: event.pointerId }
    surface.setPointerCapture(event.pointerId)
    drawSelection(origin)
    surface.dataset.state = 'dragging'
    selection.hidden = false
  })

  surface.addEventListener('pointermove', (event) => {
    if (origin?.pointerId === event.pointerId) drawSelection(point(event))
  })
  surface.addEventListener('pointercancel', resetPointer)
  surface.addEventListener('lostpointercapture', resetPointer)

  surface.addEventListener('pointerup', (event) => {
    if (origin?.pointerId !== event.pointerId) return
    const { left, top, right, bottom } = drawSelection(point(event))
    if (right - left < minimumSide || bottom - top < minimumSide) {
      resetPointer(event)
      return
    }

    origin = null
    surface.dataset.state = 'scanning'
    const selected = {
      left: left / window.innerWidth,
      top: top / window.innerHeight,
      right: right / window.innerWidth,
      bottom: bottom / window.innerHeight,
    }
    if (reducedMotion.matches) finish(selected)
    else sweepTimer = window.setTimeout(() => finish(selected), 180)
  })

  void initialize().catch(() => finish({ failed: true }))
}
