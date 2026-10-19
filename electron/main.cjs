const { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, Notification, shell, Tray } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { pathToFileURL } = require('node:url')

let apiServer
let runningServerPromise
let mainWindow
let tray
let workspaceRoot = null
const workspaceRoots = new Map()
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
  runningServerPromise = startServer({
    port: isDevelopment ? 3001 : 0,
    webRoot: isDevelopment ? undefined : path.join(__dirname, '..', 'dist'),
    configPath,
  })
  const runningServer = await runningServerPromise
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

  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.on('close', (event) => {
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

  await mainWindow.loadURL(isDevelopment ? 'http://127.0.0.1:5173' : runningServer.url)
  createTray()
  globalShortcut.register('CommandOrControl+Shift+N', () => {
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

function createTray() {
  if (tray) return
  tray = new Tray(nativeImage.createEmpty())
  tray.setToolTip('NEON_SOUL')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show NEON_SOUL', click: () => { mainWindow.show(); mainWindow.focus() } },
    { label: 'Export memory vault', click: () => mainWindow.webContents.send('memory:export-request') },
    { label: 'Open data folder', click: () => shell.openPath(app.getPath('userData')) },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.isQuitting = true; app.quit() } },
  ]))
  tray.on('click', () => {
    if (mainWindow.isVisible()) mainWindow.hide()
    else mainWindow.show()
  })
}

ipcMain.handle('memory:load', async () => {
  try {
    return JSON.parse(await fs.readFile(dataPath(), 'utf8'))
  } catch (error) {
    if (error && error.code === 'ENOENT') return null
    throw error
  }
})

ipcMain.handle('memory:save', async (_event, state) => {
  const temporaryPath = `${dataPath()}.${process.pid}.tmp`
  await fs.writeFile(temporaryPath, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 })
  await fs.rename(temporaryPath, dataPath())
  return { saved: true }
})

ipcMain.handle('memory:export', async (_event, state) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Export NEON_SOUL memory vault',
    defaultPath: 'neon-soul-memory.json',
    filters: [{ name: 'NEON_SOUL Memory', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePath) return { canceled: true }
  await fs.writeFile(result.filePath, JSON.stringify(state, null, 2), 'utf8')
  return { canceled: false, filePath: result.filePath }
})

ipcMain.handle('memory:import', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Import NEON_SOUL memory vault',
    properties: ['openFile'],
    filters: [{ name: 'NEON_SOUL Memory', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePaths[0]) return { canceled: true }
  return { canceled: false, state: JSON.parse(await fs.readFile(result.filePaths[0], 'utf8')) }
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

function workspaceResult() {
  return { selected: Boolean(workspaceRoot), root: workspaceRoot, roots: [...workspaceRoots.keys()] }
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
  for (const [label, root] of workspaceRoots) {
    if (isInsideWorkspace(root, filePath)) {
      const relative = path.relative(root, filePath)
      return relative ? `${label}/${relative.split(path.sep).join('/')}` : label
    }
  }
  return filePath
}

async function resolveWorkspacePath(relativePath, { allowMissing = false } = {}) {
  requireWorkspace()
  if (typeof relativePath !== 'string' || !relativePath.trim() || path.isAbsolute(relativePath)) {
    throw new Error('A relative workspace path is required.')
  }

  const pathSegments = relativePath.split(/[\\/]+/).filter(Boolean)
  const namedRoot = workspaceRoots.get(pathSegments[0])
  const root = namedRoot ?? workspaceRoot
  const relativeTarget = namedRoot ? pathSegments.slice(1).join(path.sep) : relativePath
  const candidate = path.resolve(root, relativeTarget || '.')
  if (!isInsideWorkspace(root, candidate)) throw new Error('The requested path is outside the selected project folder.')

  try {
    const resolved = await fs.realpath(candidate)
    if (!isInsideWorkspace(root, resolved)) throw new Error('The requested path resolves outside the selected project folder.')
    return resolved
  } catch (error) {
    if (!allowMissing || !error || error.code !== 'ENOENT') throw error
    const parent = await fs.realpath(path.dirname(candidate))
    if (!isInsideWorkspace(root, parent)) throw new Error('The file parent resolves outside the selected project folder.')
    return candidate
  }
}

async function listWorkspaceFiles(relativePath = '.') {
  if (relativePath === '.') {
    return [...workspaceRoots.keys()].map((name) => ({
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
  }
})

app.on('before-quit', () => {
  app.isQuitting = true
  globalShortcut.unregisterAll()
  apiServer?.close()
})
