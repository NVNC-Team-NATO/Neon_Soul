const path = require('node:path')

const MAX_CAPTURE_EDGE = 3840
const MAX_RESULT_EDGE = 1800
const MAX_RESULT_BYTES = 6 * 1024 * 1024
const displayEvents = ['display-added', 'display-removed', 'display-metrics-changed']

function matchingThumbnail(display, displays, sources) {
  const id = String(display.id)
  const source = sources.find((candidate) => candidate.display_id === id)
    ?? sources.find((candidate) => !candidate.display_id && candidate.id === `screen:${id}:0`)
    ?? (displays.length === 1 && sources.length === 1 ? sources[0] : undefined)
  return source?.thumbnail.isEmpty() === false ? source.thumbnail : null
}

function cropRect(selection, size) {
  const { left, top, right, bottom } = selection
  const coordinates = [left, top, right, bottom]
  if (!coordinates.every((value) => Number.isFinite(value) && value >= 0 && value <= 1) || left >= right || top >= bottom) {
    throw new Error('The screen selection is invalid.')
  }
  // The page sends fractions of the visible display. Use the thumbnail's actual
  // dimensions because Windows display bounds are in device-independent pixels.
  const x = Math.floor(left * size.width)
  const y = Math.floor(top * size.height)
  return {
    x,
    y,
    width: Math.ceil(right * size.width) - x,
    height: Math.ceil(bottom * size.height) - y,
  }
}

function encodeSelection(thumbnail, rect) {
  let image = thumbnail.crop(rect)
  if (image.isEmpty()) throw new Error('Could not crop the selected region.')

  const { width, height } = image.getSize()
  const scale = MAX_RESULT_EDGE / Math.max(width, height)
  if (scale < 1) {
    image = image.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) })
  }

  const png = image.toPNG()
  if (png.length && png.length <= MAX_RESULT_BYTES) return `data:image/png;base64,${png.toString('base64')}`

  const jpeg = image.toJPEG(90)
  if (jpeg.length && jpeg.length <= MAX_RESULT_BYTES) return `data:image/jpeg;base64,${jpeg.toString('base64')}`
  throw new Error('Could not encode the selected region.')
}

function createPetScanController({ BrowserWindow, desktopCapturer, screen }) {
  let active = null

  function finish(scan, { thumbnail, rect, error } = {}) {
    if (active !== scan) return
    active = null
    clearTimeout(scan.timer)
    scan.sender.removeListener('destroyed', scan.cancel)
    for (const event of displayEvents) screen.removeListener(event, scan.cancel)
    for (const { window } of scan.overlays.values()) {
      if (!window.isDestroyed()) window.destroy()
    }
    scan.overlays.clear()

    try {
      if (error) throw error
      scan.resolve(thumbnail ? { image: encodeSelection(thumbnail, rect) } : null)
    } catch (captureError) {
      scan.reject(captureError)
    }
  }

  async function openOverlays(scan, locale) {
    const displays = screen.getAllDisplays()
    if (!displays.length) throw new Error('No display is available to scan.')
    const thumbnailSize = { width: 1, height: 1 }
    for (const { bounds, scaleFactor } of displays) {
      thumbnailSize.width = Math.min(MAX_CAPTURE_EDGE, Math.max(thumbnailSize.width, Math.ceil(bounds.width * scaleFactor)))
      thumbnailSize.height = Math.min(MAX_CAPTURE_EDGE, Math.max(thumbnailSize.height, Math.ceil(bounds.height * scaleFactor)))
    }

    // Freeze the desktop before creating any overlay, so the selection UI never appears in the capture.
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize })
    if (active !== scan) return
    const loads = []
    for (const display of displays) {
      const thumbnail = matchingThumbnail(display, displays, sources)
      if (!thumbnail) continue

      const window = new BrowserWindow({
        ...display.bounds,
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        show: false,
        skipTaskbar: true,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        hasShadow: false,
        webPreferences: {
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          preload: path.join(__dirname, 'pet-scan-preload.cjs'),
        },
      })
      scan.overlays.set(window.webContents, { window, display, thumbnail, ready: false })
      window.removeMenu()
      window.setAlwaysOnTop(true, 'pop-up-menu')
      window.once('closed', scan.cancel)
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      window.webContents.on('will-navigate', (event) => event.preventDefault())
      window.webContents.once('render-process-gone', () => finish(scan, { error: new Error('The scan overlay closed unexpectedly.') }))
      loads.push(window.loadFile(path.join(__dirname, 'pet-scan-overlay.html'), { query: { locale } }))
    }

    if (!loads.length) throw new Error('Could not capture a Windows display.')
    await Promise.all(loads)
  }

  function overlaySender(event) {
    const overlay = active?.overlays.get(event.sender)
    if (!overlay || event.senderFrame !== event.sender.mainFrame) throw new Error('The screen scan overlay is unavailable.')
    return overlay
  }

  return {
    scan(sender, locale) {
      if (active) return Promise.reject(new Error('A screen scan is already open.'))

      return new Promise((resolve, reject) => {
        const scan = { sender, resolve, reject, overlays: new Map(), cancel: () => finish(scan) }
        active = scan
        sender.once('destroyed', scan.cancel)
        for (const event of displayEvents) screen.on(event, scan.cancel)
        scan.timer = setTimeout(() => finish(scan, { error: new Error('The screen scan could not start in time.') }), 15_000)
        scan.timer.unref()

        void openOverlays(scan, locale === 'zh' ? 'zh' : 'en').catch((error) => finish(scan, { error }))
      })
    },
    getFrame(event) {
      const { thumbnail } = overlaySender(event)
      const preview = thumbnail.toJPEG(86)
      if (!preview.length) throw new Error('Could not preview the captured display.')
      return `data:image/jpeg;base64,${preview.toString('base64')}`
    },
    showWhenReady(event) {
      const overlay = overlaySender(event)
      if (overlay.ready) return
      overlay.ready = true
      const overlays = [...active.overlays.values()]
      if (!overlays.every((item) => item.ready)) return

      clearTimeout(active.timer)
      const scan = active
      scan.timer = setTimeout(scan.cancel, 120_000)
      scan.timer.unref()
      const cursorDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      const focused = overlays.find((item) => item.display.id === cursorDisplay.id) ?? overlays[0]
      for (const item of overlays) {
        if (item !== focused) item.window.showInactive()
      }
      focused.window.show()
    },
    select(event, selection) {
      const { thumbnail } = overlaySender(event)
      if (selection === null) {
        finish(active)
      } else if (selection?.failed) {
        finish(active, { error: new Error('Could not show the screen selection overlay.') })
      } else {
        const rect = cropRect(selection ?? {}, thumbnail.getSize())
        finish(active, { thumbnail, rect })
      }
    },
    cancel() {
      active?.cancel()
    },
  }
}

module.exports = { createPetScanController }
