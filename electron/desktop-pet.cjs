const path = require('node:path')
const fs = require('node:fs')
const { spawn } = require('node:child_process')

function watchOcclusion(body, changed, options = {}) {
  const platform = options.platform ?? process.platform
  const spawnProcess = options.spawnProcess ?? spawn
  let child
  let stopped = false
  let fallback = false
  let startup
  const focus = () => changed(false)
  const blur = () => changed(true)
  const useFocusFallback = () => {
    if (stopped || fallback) return
    fallback = true
    clearTimeout(startup)
    child?.kill()
    body.on('focus', focus)
    body.on('blur', blur)
    changed(!body.isFocused())
    options.onFallback?.()
  }
  if (platform !== 'win32') useFocusFallback()
  else {
    try {
      const handle = body.getNativeWindowHandle()
      const numericHandle = handle.length >= 8 ? handle.readBigUInt64LE().toString() : String(handle.readUInt32LE())
      const ownerProcessId = options.processId ?? process.pid
      if (!Number.isSafeInteger(ownerProcessId) || ownerProcessId <= 0) throw new Error('Invalid desktop pet owner process.')
      // Node can read the bundled script inside app.asar; PowerShell cannot open it as a file.
      const source = fs.readFileSync(options.helperPath ?? path.join(__dirname, 'windows-occlusion.ps1'), 'utf8')
      const command = `& {\n${source}\n} -Handle '${numericHandle}' -OwnerProcessId ${ownerProcessId}`
      child = spawnProcess('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64'),
      ], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
      let buffer = ''
      child.stdout.on('data', (chunk) => {
        if (stopped || fallback) return
        buffer += chunk.toString()
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (line === '0' || line === '1') {
            clearTimeout(startup)
            changed(line === '1')
          } else if (line === 'error') useFocusFallback()
        }
        if (buffer.length > 64) useFocusFallback()
      })
      child.once('error', useFocusFallback)
      child.once('exit', useFocusFallback)
      startup = setTimeout(useFocusFallback, 8_000)
      startup.unref?.()
    } catch {
      useFocusFallback()
    }
  }
  return () => {
    stopped = true
    clearTimeout(startup)
    child?.kill()
    body.removeListener('focus', focus)
    body.removeListener('blur', blur)
  }
}

function createDesktopPetController(options) {
  const { BrowserWindow, screen, preloadPath, getMainWindow, getBaseUrl, changed } = options
  let body = null
  let chat = null
  let active = false
  let occluded = false
  let entering = null
  let generation = 0
  let disposed = false
  let closing = false
  let stopWatching
  const state = () => ({ active, occluded })
  const windows = () => [body, chat].filter((window) => window && !window.isDestroyed())
  const notify = () => changed(state())
  const showMain = () => {
    const main = getMainWindow()
    if (main && !main.isDestroyed()) { main.show(); main.focus() }
  }
  const exit = ({ show = true } = {}) => {
    generation += 1
    stopWatching?.()
    stopWatching = undefined
    active = false
    occluded = false
    closing = true
    for (const window of windows()) {
      try { window.setIgnoreMouseEvents(false, { forward: true }) } catch { /* The renderer may already be gone. */ }
      window.destroy()
    }
    body = null
    chat = null
    closing = false
    notify()
    if (show && !disposed) showMain()
    return state()
  }
  const ready = (window, url) => new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timeout)
      window.removeListener('ready-to-show', shown)
      window.removeListener('closed', closed)
    }
    const shown = () => { cleanup(); resolve() }
    const closed = () => { cleanup(); reject(new Error('Desktop pet window closed before it was ready.')) }
    const timeout = setTimeout(() => {
      cleanup()
      reject(new Error('Desktop pet window did not become ready.'))
    }, 30_000)
    timeout.unref?.()
    window.once('ready-to-show', shown)
    window.once('closed', closed)
    Promise.resolve().then(() => window.loadURL(url)).catch((error) => { cleanup(); reject(error) })
  })
  const enter = () => {
    if (disposed) return Promise.reject(new Error('Desktop pet controller has been disposed.'))
    if (active) return Promise.resolve(state())
    if (entering) return entering
    const ticket = ++generation
    entering = (async () => {
      try {
        const area = screen.getPrimaryDisplay().workArea
        const shared = {
          transparent: true, frame: false, backgroundColor: '#00000000',
          hasShadow: false, show: false, skipTaskbar: true,
          resizable: false, maximizable: false, fullscreenable: false,
          webPreferences: {
            contextIsolation: true, nodeIntegration: false, sandbox: true,
            preload: preloadPath,
          },
        }
        const bodyWidth = Math.min(360, area.width)
        const bodyHeight = Math.min(600, area.height)
        const chatWidth = Math.min(380, area.width)
        const chatHeight = Math.min(420, area.height)
        body = new BrowserWindow({ ...shared,
          width: bodyWidth, height: bodyHeight,
          x: area.x + Math.min(24, Math.max(0, area.width - bodyWidth)),
          y: area.y + Math.max(0, area.height - bodyHeight - 24),
          alwaysOnTop: false,
        })
        chat = new BrowserWindow({ ...shared,
          width: chatWidth, height: chatHeight,
          x: area.x + Math.max(0, area.width - chatWidth - 24),
          y: area.y + Math.max(0, area.height - chatHeight - 24),
          alwaysOnTop: true,
        })
        for (const window of windows()) {
          window.on('close', (event) => {
            if (closing || disposed) return
            event.preventDefault()
            exit()
          })
          window.on('closed', () => {
            if (!closing && !disposed) exit()
          })
          window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
          window.webContents.on('render-process-gone', () => { if (!disposed) exit() })
        }
        const bodyUrl = new URL(getBaseUrl())
        bodyUrl.searchParams.set('pet', 'body')
        const chatUrl = new URL(getBaseUrl())
        chatUrl.searchParams.set('pet', 'chat')
        await Promise.all([ready(body, bodyUrl.href), ready(chat, chatUrl.href)])
        if (disposed || ticket !== generation) return state()
        active = true
        body.showInactive()
        chat.showInactive()
        getMainWindow()?.hide()
        notify()
        stopWatching = watchOcclusion(body, (covered) => {
          if (!active || disposed || occluded === covered) return
          occluded = covered
          notify()
        }, options.occlusion)
        return state()
      } catch (error) {
        if (ticket !== generation || disposed) return state()
        exit()
        throw error
      } finally {
        entering = null
      }
    })()
    return entering
  }
  return {
    enter, exit, state, windows,
    setMousePassthrough(sender, ignore) {
      if (typeof ignore !== 'boolean') throw new TypeError('Mouse passthrough must be a boolean.')
      const window = windows().find((candidate) => candidate.webContents === sender)
      if (!window) throw new Error('Mouse passthrough is only available to desktop pet windows.')
      window.setIgnoreMouseEvents(ignore, { forward: true })
      return { ignoring: ignore }
    },
    isKnownSender(sender) {
      const main = getMainWindow()
      return [main, ...windows()].some((window) => window && !window.isDestroyed() && window.webContents === sender)
    },
    dispose() {
      if (disposed) return
      disposed = true
      exit({ show: false })
    },
  }
}

module.exports = { createDesktopPetController, watchOcclusion }
