const { app, BrowserWindow, desktopCapturer, dialog, globalShortcut, ipcMain, Menu, nativeImage, Notification, screen, shell, Tray } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { pathToFileURL } = require('node:url')

let homeLife
let apiServer
let runningServerPromise
let mainWindow
let tray
let desktopPet
let petScan
let rendererBaseUrl
let memoryCache
let memoryLoaded = false
let memoryLoading
let memoryWriteChain = Promise.resolve()
let memoryWritesPending = 0
let flushingQuit = false
let workspaceRoot = null
const workspaceRoots = new Map()
let workspacePermissionMode = 'ask'
let permissionWriteChain = Promise.resolve()
const isDevelopment = process.argv.includes('--dev')
const MAX_AGENT_FILE_BYTES = 100_000
const MAX_AGENT_OUTPUT_CHARS = 12_000
const blockedWorkspaceFileNames = new Set(['.env', '.npmrc', '.pypirc', 'credentials', 'credentials.json', 'id_rsa', 'id_ed25519'])
const blockedWorkspaceExtensions = new Set(['.key', '.pem', '.pfx', '.p12'])

async function startApiServer() {
  if (runningServerPromise) return runningServerPromise

  const configPath = path.join(app.getPath('userData'), '.env')
  process.env.NEON_SOUL_CONFIG_PATH = configPath

  const serverModuleUrl = pathToFileURL(path.join(__dirname, '..', 'dist-server', 'server', 'index.js')).href
  const { startServer } = await import(serverModuleUrl)
  await loadMemoryCache()
  runningServerPromise = startServer({
    lastNoriTurn: () => memoryCache?.noriLife?.updated ?? 0,
    lifeFile: path.join(app.getPath('userData'), 'nori-life.json'),
    notebookDesktop: app.getPath('desktop'),
    port: isDevelopment ? 3001 : 0,
    webRoot: isDevelopment ? undefined : path.join(__dirname, '..', 'dist'),
    configPath,
  })
  const runningServer = await runningServerPromise
  homeLife = runningServer.life
  apiServer = runningServer.server
  return runningServer
}

async function initializeWorkspace() {
  const configuredRoot = process.env.NEON_SOUL_WORKSPACE_ROOT ?? process.cwd()
  workspaceRoot = await fs.realpath(configuredRoot)
  workspaceRoots.clear()
  workspaceRoots.set('CURRENT_PROJECT', workspaceRoot)

  const homeDirectory = app.getPath('home')
  for (const [label, directoryName] of [
    ['Desktop', 'Desktop'],
    ['Documents', 'Documents'],
    ['Downloads', 'Downloads'],
  ]) {
    try {
      const directory = await fs.realpath(path.join(homeDirectory, directoryName))
      const stat = await fs.stat(directory)
      if (stat.isDirectory()) workspaceRoots.set(label, directory)
    } catch (error) {
      if (!error || error.code !== 'ENOENT') throw error
    }
  }
  workspacePermissionMode = 'ask'
  try {
    const saved = JSON.parse(await fs.readFile(permissionPath(), 'utf8'))
    if (saved?.permissionMode === 'full-access') workspacePermissionMode = 'full-access'
  } catch (error) {
    if (error?.code !== 'ENOENT') console.warn('Could not load agent permissions; using Ask for approval.')
  }
}

function permissionPath() {
  return path.join(app.getPath('userData'), 'neon-soul-permissions.json')
}

function setWorkspacePermissionMode(mode) {
  if (mode !== 'ask' && mode !== 'full-access') {
    return Promise.reject(new Error('The agent permission mode must be ask or full-access.'))
  }
  const operation = permissionWriteChain.then(async () => {
    const target = permissionPath()
    const temporaryPath = `${target}.${process.pid}.tmp`
    try {
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.writeFile(temporaryPath, JSON.stringify({ permissionMode: mode }, null, 2), { encoding: 'utf8', mode: 0o600 })
      await fs.rename(temporaryPath, target)
    } catch (error) {
      await fs.unlink(temporaryPath).catch(() => {})
      throw error
    }
    workspacePermissionMode = mode
    return workspaceResult()
  })
  permissionWriteChain = operation.catch(() => {})
  return operation
}

let waitingForRestore = false
function releaseRestoreKey() {
  if (!waitingForRestore) return
  globalShortcut.unregister('Alt+A')
  waitingForRestore = false
}

function restoreWithKey() {
  releaseRestoreKey()
  if (!restoreHiddenPet()) showNormalWindow()
}

// Capture the shortcut locally while focused, globally only while hidden.
app.on('browser-window-created', (_event, window) => {
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !input.alt || input.control || input.meta || input.shift ||
        input.isAutoRepeat || input.isComposing || input.code !== 'KeyA') return
    if (!desktopPet?.isKnownSender(window.webContents)) return
    event.preventDefault()
    if (!waitingForRestore) {
      waitingForRestore = globalShortcut.register('Alt+A', restoreWithKey)
      if (!waitingForRestore) console.warn('Alt+A unavailable. Use Ctrl+Shift+N or the tray to restore.')
    }
    petScan?.cancel()
    if (!desktopPet.state().active && desktopPet.windows().length) desktopPet.exit({ show: false })
    for (const surface of [mainWindow, ...desktopPet.windows()]) {
      if (surface && !surface.isDestroyed()) surface.hide()
    }
  })
})

function restoreHiddenPet() {
  const windows = desktopPet?.windows() ?? []
  if (!desktopPet?.state().active || !windows.length || windows.some(window => window.isVisible())) return false
  releaseRestoreKey()
  for (const window of windows) window.showInactive()
  return true
}

async function createWindow() {
  const runningServer = await startApiServer()
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#080a0d',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  mainWindow.on('show', releaseRestoreKey)
  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.on('close', (event) => {
    if (!app.isQuitting && (desktopPet?.state().active || desktopPet?.windows().length)) {
      event.preventDefault()
      desktopPet.exit()
      return
    }
    if (!app.isQuitting && !isDevelopment) {
      event.preventDefault()
      mainWindow.hide()
    }
  })
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  rendererBaseUrl = isDevelopment ? 'http://127.0.0.1:5173' : runningServer.url
  // Lazy loading also keeps isolated workspace-IPC tests independent of window setup.
  const { createDesktopPetController } = require('./desktop-pet.cjs')
  desktopPet?.dispose()
  desktopPet = createDesktopPetController({
    BrowserWindow, screen, preloadPath: path.join(__dirname, 'preload.cjs'),
    getMainWindow: () => mainWindow,
    getBaseUrl: () => rendererBaseUrl,
    changed: (state) => broadcastToAppWindows('pet:state', state),
    occlusion: { onFallback: () => console.warn('Desktop pet occlusion is unavailable; keeping the always-on-top model visible.') },
  })
  if (process.platform === 'win32') {
    const { createPetScanController } = require('./pet-scan.cjs')
    petScan?.cancel()
    petScan = createPetScanController({ BrowserWindow, desktopCapturer, screen })
  }
  await mainWindow.loadURL(rendererBaseUrl)
  createTray()
  globalShortcut.register('CommandOrControl+Shift+N', () => {
    if (restoreHiddenPet()) return
    if (desktopPet.state().active || desktopPet.windows().length) { desktopPet.exit(); return }
    if (mainWindow.isVisible()) mainWindow.hide()
    else {
      mainWindow.show()
      mainWindow.focus()
    }
  })
}

function dataPath() {
  return path.join(app.getPath('userData'), 'neon-soul-memory.json')
}

function appWindows() {
  return [mainWindow, ...(desktopPet?.windows() ?? [])].filter((window) => window && !window.isDestroyed())
}

function broadcastToAppWindows(channel, value, exceptSender, ...metadata) {
  for (const window of appWindows()) {
    if (window.webContents !== exceptSender && !window.webContents.isDestroyed()) {
      window.webContents.send(channel, value, ...metadata)
    }
  }
}

function requireAppSender(event) {
  if (!desktopPet?.isKnownSender(event?.sender)) throw new Error('This request must come from a NEON_SOUL window.')
}

async function loadMemoryCache() {
  if (memoryLoaded) return memoryCache
  if (!memoryLoading) {
    memoryLoading = (async () => {
      try { memoryCache = JSON.parse(await fs.readFile(dataPath(), 'utf8')) }
      catch (error) {
        if (!error || error.code !== 'ENOENT') throw error
        memoryCache = null
      }
      memoryLoaded = true
      return memoryCache
    })().finally(() => { memoryLoading = undefined })
  }
  return memoryLoading
}

async function currentMemory() {
  await memoryWriteChain
  return loadMemoryCache()
}

function saveMemory(state, sender, kind = 'live') {
  const serialized = JSON.stringify(state, null, 2)
  if (!serialized) return Promise.reject(new Error('A memory vault state is required.'))
  const snapshot = JSON.parse(serialized)
  const operation = memoryWriteChain.then(async () => {
    const previous = await loadMemoryCache()
    if (JSON.stringify(previous, null, 2) === serialized) return { saved: true }
    const temporaryPath = `${dataPath()}.${process.pid}.tmp`
    try {
      await fs.mkdir(path.dirname(dataPath()), { recursive: true })
      await fs.writeFile(temporaryPath, serialized, { encoding: 'utf8', mode: 0o600 })
      await fs.rename(temporaryPath, dataPath())
    } catch (error) {
      await fs.unlink(temporaryPath).catch(() => {})
      throw error
    }
    if (snapshot.memoryClearId && snapshot.memoryClearId !== previous?.memoryClearId &&
        /^MEMORY CLEARED \/\/ (ALL PERSONAS|NORI)$/.test(snapshot.systemLogs?.find(line => line.startsWith('MEMORY CLEARED // ')))) {
      homeLife?.clear()
    }
    memoryCache = snapshot
    memoryLoaded = true
    broadcastToAppWindows('memory:updated', snapshot, sender, { kind })
    return { saved: true }
  })
  memoryWritesPending += 1
  const result = operation.finally(() => { memoryWritesPending -= 1 })
  memoryWriteChain = result.catch(() => {})
  return result
}

function showNormalWindow() {
  if (desktopPet?.state().active || desktopPet?.windows().length) desktopPet.exit()
  else if (mainWindow && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus() }
}

function createTray() {
  if (tray) return
  tray = new Tray(nativeImage.createEmpty())
  tray.setToolTip('NEON_SOUL')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show NEON_SOUL', click: showNormalWindow },
    { label: 'Export memory vault', click: () => mainWindow.webContents.send('memory:export-request') },
    { label: 'Open data folder', click: () => shell.openPath(app.getPath('userData')) },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.isQuitting = true; app.quit() } },
  ]))
  tray.on('click', () => {
    if (restoreHiddenPet()) return
    if (desktopPet?.state().active || desktopPet?.windows().length) { showNormalWindow(); return }
    if (mainWindow.isVisible()) mainWindow.hide()
    else mainWindow.show()
  })
}

ipcMain.handle('pet:enter', (event) => { requireAppSender(event); return desktopPet.enter() })
ipcMain.handle('pet:exit', (event) => { requireAppSender(event); return desktopPet.exit() })
ipcMain.handle('pet:get-state', (event) => { requireAppSender(event); return desktopPet.state() })
ipcMain.handle('pet:set-mouse-passthrough', (event, ignore) => {
  requireAppSender(event)
  return desktopPet.setMousePassthrough(event.sender, ignore)
})
ipcMain.handle('pet:scan-screen', (event, locale) => {
  if (!petScan) throw new Error('Desktop pet screen scanning is available on Windows.')
  const frame = event.senderFrame
  if (!desktopPet.state().active || !frame || frame !== event.sender.mainFrame
    || new URL(frame.url).origin !== new URL(rendererBaseUrl).origin
    || !desktopPet.windows().some((window) => window.webContents === event.sender)) {
    throw new Error('A screen scan must be started from the active desktop pet.')
  }
  return petScan.scan(event.sender, locale)
})
ipcMain.handle('pet-scan:frame', (event) => petScan?.getFrame(event))
ipcMain.handle('pet-scan:ready', (event) => petScan?.showWhenReady(event))
ipcMain.handle('pet-scan:finish', (event, selection) => petScan?.select(event, selection))

ipcMain.handle('nori:open-folder', async (event) => {
  requireAppSender(event)
  if (!homeLife) throw new Error('Notebook unavailable.')
  const error = await shell.openPath(homeLife.folder())
  if (error) throw new Error('Unable to open the notebook folder.')
})
ipcMain.handle('nori:page', async (event, action, args) => {
  requireAppSender(event)
  const state = await currentMemory()
  if (!homeLife || (state && state.currentPersonaId !== 'nori') || !args || typeof args !== 'object') {
    return { error: 'Nori notebook unavailable.' }
  }
  try {
    if (action === 'save_nori_page') return { saved: true, id: homeLife.writePage(args.shelf, args.text) }
    if (action === 'read_nori_page') return homeLife.readPage(args.id)
  } catch {
    return { error: 'Notebook page unavailable. Check the file or entry.' }
  }
  return { error: 'Unsupported notebook action.' }
})

ipcMain.handle('memory:load', currentMemory)
ipcMain.handle('memory:save', (event, state) => saveMemory(state, event?.sender))

ipcMain.handle('memory:export', async (_event, state) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Export NEON_SOUL memory vault',
    defaultPath: 'neon-soul-memory.json',
    filters: [{ name: 'NEON_SOUL Memory', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePath) return { canceled: true }
  await fs.writeFile(result.filePath, JSON.stringify((await currentMemory()) ?? state, null, 2), 'utf8')
  return { canceled: false, filePath: result.filePath }
})

ipcMain.handle('memory:import', async (event) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Import NEON_SOUL memory vault',
    properties: ['openFile'],
    filters: [{ name: 'NEON_SOUL Memory', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePaths[0]) return { canceled: true }
  const state = JSON.parse(await fs.readFile(result.filePaths[0], 'utf8'))
  await saveMemory(state, event?.sender, 'import')
  return { canceled: false, state }
})

async function chooseFile(filters) {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters })
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
}

ipcMain.handle('file:choose-image', async () => {
  const filePath = await chooseFile([{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }])
  if (!filePath) return null
  const extension = path.extname(filePath).slice(1).toLowerCase().replace('jpg', 'jpeg')
  return `data:image/${extension};base64,${(await fs.readFile(filePath)).toString('base64')}`
})

ipcMain.handle('file:choose-audio', async () => chooseFile([
  { name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac'] },
]))

ipcMain.handle('file:choose-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] })
  return result.canceled ? null : result.filePaths[0]
})

function activeWorkspaceRoots() {
  const roots = new Map(workspaceRoots)
  if (workspacePermissionMode === 'full-access' && workspaceRoot) {
    roots.set('Home', app.getPath('home'))
    roots.set('FileSystem', path.parse(workspaceRoot).root)
  }
  return roots
}

function workspaceResult() {
  return {
    selected: Boolean(workspaceRoot), root: workspaceRoot,
    roots: [...activeWorkspaceRoots().keys()], permissionMode: workspacePermissionMode,
  }
}

function requireWorkspace() {
  if (!workspaceRoot) throw new Error('Select a project folder before using workspace tools.')
  return workspaceRoot
}

function isInsideWorkspace(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function displayWorkspacePath(filePath) {
  for (const [label, root] of activeWorkspaceRoots()) {
    if (isInsideWorkspace(root, filePath)) {
      const relative = path.relative(root, filePath)
      return relative ? `${label}/${relative.split(path.sep).join('/')}` : label
    }
  }
  return filePath
}

async function resolveWorkspacePath(relativePath, { allowMissing = false } = {}) {
  requireWorkspace()
  const fullAccess = workspacePermissionMode === 'full-access'
  if (typeof relativePath !== 'string' || !relativePath.trim() || relativePath.includes('\0') || (!fullAccess && path.isAbsolute(relativePath))) {
    throw new Error('A relative workspace path is required.')
  }

  const pathSegments = relativePath.split(/[\\/]+/).filter(Boolean)
  const namedRoot = activeWorkspaceRoots().get(pathSegments[0])
  const root = namedRoot ?? workspaceRoot
  const relativeTarget = namedRoot ? pathSegments.slice(1).join(path.sep) : relativePath
  const candidate = path.resolve(root, relativeTarget || '.')
  if (!fullAccess && !isInsideWorkspace(root, candidate)) throw new Error('The requested path is outside the selected project folder.')

  try {
    const resolved = await fs.realpath(candidate)
    if (!fullAccess && !isInsideWorkspace(root, resolved)) throw new Error('The requested path resolves outside the selected project folder.')
    return resolved
  } catch (error) {
    if (!allowMissing || !error || error.code !== 'ENOENT') throw error
    const parent = await fs.realpath(path.dirname(candidate))
    if (!fullAccess && !isInsideWorkspace(root, parent)) throw new Error('The file parent resolves outside the selected project folder.')
    return candidate
  }
}

async function listWorkspaceFiles(relativePath = '.') {
  if (relativePath === '.') {
    return [...activeWorkspaceRoots().keys()].map((name) => ({
      name,
      path: name,
      type: 'directory',
    }))
  }

  const target = await resolveWorkspacePath(relativePath)
  const entries = await fs.readdir(target, { withFileTypes: true })
  const ignoredNames = new Set(['.git', 'node_modules', 'dist', 'dist-server', 'release'])
  return entries
    .filter((entry) => !ignoredNames.has(entry.name))
    .slice(0, 500)
    .map((entry) => ({
      name: entry.name,
      path: path.join(relativePath, entry.name).split(path.sep).join('/'),
      type: entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : 'other',
    }))
}

function assertWorkspaceFileIsAllowed(filePath) {
  if (workspacePermissionMode === 'full-access') return
  const name = path.basename(filePath).toLowerCase()
  if (blockedWorkspaceFileNames.has(name) || blockedWorkspaceExtensions.has(path.extname(name))) {
    throw new Error('Credential and key files are not available to the AI agent.')
  }
}

function truncateOutput(value) {
  return value.length > MAX_AGENT_OUTPUT_CHARS
    ? `${value.slice(0, MAX_AGENT_OUTPUT_CHARS)}\n[Output truncated]`
    : value
}

ipcMain.handle('workspace:get', () => workspaceResult())
ipcMain.handle('workspace:set-permission-mode', (_event, mode) => setWorkspacePermissionMode(mode))

ipcMain.handle('workspace:select', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select a project folder for NEON_SOUL agent access',
    properties: ['openDirectory'],
  })
  if (result.canceled || !result.filePaths[0]) return workspaceResult()
  workspaceRoot = await fs.realpath(result.filePaths[0])
  workspaceRoots.set('CURRENT_PROJECT', workspaceRoot)
  return workspaceResult()
})

ipcMain.handle('workspace:list-files', async (_event, relativePath) => ({
  files: await listWorkspaceFiles(relativePath),
}))

ipcMain.handle('workspace:read-file', async (_event, relativePath) => {
  const filePath = await resolveWorkspacePath(relativePath)
  assertWorkspaceFileIsAllowed(filePath)
  const stat = await fs.stat(filePath)
  if (!stat.isFile()) throw new Error('The requested workspace path is not a file.')
  if (stat.size > MAX_AGENT_FILE_BYTES) throw new Error('The requested file exceeds the 100 KB agent read limit.')
  return { path: displayWorkspacePath(filePath), content: await fs.readFile(filePath, 'utf8') }
})

ipcMain.handle('workspace:write-file', async (_event, request) => {
  if (!request || typeof request.relativePath !== 'string' || typeof request.content !== 'string') {
    throw new Error('The workspace write request is invalid.')
  }
  if (request.append !== undefined && typeof request.append !== 'boolean') {
    throw new Error('The workspace append flag must be a boolean.')
  }
  if (Buffer.byteLength(request.content, 'utf8') > MAX_AGENT_FILE_BYTES) {
    throw new Error('The workspace write exceeds the 100 KB agent write limit.')
  }
  const filePath = await resolveWorkspacePath(request.relativePath, { allowMissing: true })
  assertWorkspaceFileIsAllowed(filePath)
  if (request.append) {
    const stat = await fs.stat(filePath)
    if (!stat.isFile()) throw new Error('Only an existing file can receive additional chunks.')
    await fs.appendFile(filePath, request.content, { encoding: 'utf8' })
  } else {
    await fs.writeFile(filePath, request.content, { encoding: 'utf8' })
  }
  return { path: displayWorkspacePath(filePath), written: true }
})

ipcMain.handle('workspace:run-command', async (_event, command) => {
  const root = requireWorkspace()
  if (typeof command !== 'string' || !command.trim() || command.length > 4_000) {
    throw new Error('A workspace command between 1 and 4,000 characters is required.')
  }

  return new Promise((resolveCommand, rejectCommand) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
      cwd: root,
      windowsHide: true,
    })
    let output = ''
    const appendOutput = (chunk) => { output = truncateOutput(`${output}${chunk.toString()}`) }
    child.stdout.on('data', appendOutput)
    child.stderr.on('data', appendOutput)
    const timeout = setTimeout(() => child.kill(), 60_000)
    child.once('error', (error) => {
      clearTimeout(timeout)
      rejectCommand(error)
    })
    child.once('close', (exitCode) => {
      clearTimeout(timeout)
      resolveCommand({ exitCode, output: truncateOutput(output) })
    })
  })
})

ipcMain.handle('notification:show', (_event, { title, body }) => {
  if (Notification.isSupported()) new Notification({ title, body }).show()
})

app.whenReady()
  .then(async () => {
    await initializeWorkspace()
    await createWindow()
  })
  .catch((error) => {
    console.error('Failed to launch NEON_SOUL:', error)
    app.exit(1)
  })

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    if (app.isQuitting) app.quit()
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createWindow()
  } else showNormalWindow()
})

app.on('before-quit', (event) => {
  app.isQuitting = true
  if (!flushingQuit) {
    petScan?.cancel()
    desktopPet?.dispose()
    globalShortcut.unregisterAll()
    homeLife?.stop()
    apiServer?.close()
  }
  if (memoryWritesPending > 0) {
    event.preventDefault()
    if (!flushingQuit) {
      flushingQuit = true
      void (async () => {
        while (memoryWritesPending > 0) await memoryWriteChain
        app.quit()
      })()
    }
  }
})
