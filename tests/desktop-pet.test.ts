import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createContext, runInContext } from 'node:vm'

const require = createRequire(new URL('../electron/main.cjs', import.meta.url))
const { createDesktopPetController, watchOcclusion } = require('../electron/desktop-pet.cjs')
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

class FakeContents extends EventEmitter {
  sent: Array<{ channel: string; value: unknown; metadata?: unknown }> = []
  send(channel: string, value: unknown, metadata?: unknown) { this.sent.push({ channel, value, metadata }) }
  isDestroyed() { return false }
  setWindowOpenHandler() {}
}

class FakeWindow extends EventEmitter {
  static created: FakeWindow[] = []
  webContents = new FakeContents()
  visible = true
  focused = true
  destroyed = false
  failLoad = false
  url = ''
  mousePassthrough: Array<{ ignore: boolean; options: { forward: boolean } }> = []
  constructor(readonly options: Record<string, unknown> = {}) {
    super()
    FakeWindow.created.push(this)
    this.visible = options.show !== false
  }
  isDestroyed() { return this.destroyed }
  isFocused() { return this.focused }
  isVisible() { return this.visible }
  isMinimized() { return false }
  show() { this.visible = true }
  showInactive() { this.visible = true }
  hide() { this.visible = false }
  focus() { this.focused = true; this.emit('focus') }
  setIgnoreMouseEvents(ignore: boolean, options: { forward: boolean }) { this.mousePassthrough.push({ ignore, options }) }
  destroy() { this.destroyed = true; this.visible = false; this.emit('closed') }
  async loadURL(url: string) { this.url = url; if (this.failLoad) throw new Error('Mock renderer failed') }
  getNativeWindowHandle() {
    const handle = Buffer.alloc(8)
    handle.writeBigUInt64LE(12345n)
    return handle
  }
  close() {
    let prevented = false
    this.emit('close', { preventDefault: () => { prevented = true } })
    if (!prevented) this.destroy()
  }
}

function petController() {
  FakeWindow.created = []
  const main = new FakeWindow()
  const changes: Array<{ active: boolean; occluded: boolean }> = []
  const controller = createDesktopPetController({
    BrowserWindow: FakeWindow,
    screen: { getPrimaryDisplay: () => ({ workArea: { x: 100, y: 50, width: 1600, height: 1000 } }) },
    preloadPath: '/mock/preload.cjs', getMainWindow: () => main,
    getBaseUrl: () => 'http://127.0.0.1:31234/?existing=value',
    changed: (state: { active: boolean; occluded: boolean }) => changes.push(state),
    occlusion: { platform: 'linux' },
  })
  return { main, controller, changes }
}

test('pet mode is explicit and hides normal window only after both secure transparent windows are ready', async () => {
  const { main, controller } = petController()
  assert.equal(FakeWindow.created.length, 1)
  assert.deepEqual(controller.state(), { active: false, occluded: false })
  const entering = controller.enter()
  assert.equal(controller.enter(), entering, 'concurrent enter reuses the same pair')
  const [body, chat] = FakeWindow.created.slice(1)
  assert.equal(body.options.alwaysOnTop, true)
  assert.equal(chat.options.alwaysOnTop, true)
  assert.equal(chat.options.x, 1296)
  assert.equal(chat.options.y, 606)
  for (const window of [body, chat]) {
    assert.equal(window.options.transparent, true)
    assert.equal(window.options.frame, false)
    assert.equal(window.options.skipTaskbar, true)
    assert.deepEqual(window.options.webPreferences, {
      contextIsolation: true, nodeIntegration: false, sandbox: true, preload: '/mock/preload.cjs',
    })
  }
  body.emit('ready-to-show')
  await Promise.resolve()
  assert.equal(main.visible, true)
  chat.emit('ready-to-show')
  assert.deepEqual(await entering, { active: true, occluded: false })
  assert.equal(new URL(body.url).searchParams.get('pet'), 'body')
  assert.equal(new URL(chat.url).searchParams.get('pet'), 'chat')
  assert.equal(new URL(body.url).searchParams.get('existing'), 'value')
  assert.equal(main.visible, false)
  assert.equal(body.visible, true)
  assert.equal(chat.visible, true)
  assert.equal(controller.isKnownSender(main.webContents), true)
  assert.equal(controller.isKnownSender(chat.webContents), true)
  assert.equal(controller.isKnownSender(new FakeContents()), false)
  chat.close()
  assert.deepEqual(controller.state(), { active: false, occluded: false })
  assert.equal(body.destroyed, true)
  assert.equal(chat.destroyed, true)
  assert.equal(main.visible, true)
  assert.equal(main.focused, true)
  controller.dispose()
})

test('pet readiness cancellation or renderer failure restores the normal window and destroys both partial windows', async () => {
  for (const fail of [false, true]) {
    const { main, controller } = petController()
    const entering = controller.enter()
    const [body, chat] = FakeWindow.created.slice(1)
    if (fail) {
      chat.failLoad = true
      body.emit('ready-to-show')
      await assert.rejects(entering, /Mock renderer failed/)
    } else {
      controller.exit()
      assert.deepEqual(await entering, { active: false, occluded: false })
    }
    assert.equal(body.destroyed, true)
    assert.equal(chat.destroyed, true)
    assert.equal(main.visible, true)
    controller.dispose()
  }
})

test('always-on-top pet fallback stays uncovered on focus loss and disposes without showing the main window', async () => {
  const { main, controller, changes } = petController()
  const entering = controller.enter()
  const [body, chat] = FakeWindow.created.slice(1)
  body.focused = false
  body.emit('ready-to-show'); chat.emit('ready-to-show')
  await entering
  body.emit('blur')
  assert.deepEqual(changes.at(-1), { active: true, occluded: false })
  body.emit('focus')
  assert.deepEqual(changes.at(-1), { active: true, occluded: false })
  assert.equal(body.listenerCount('blur'), 0, 'focus changes never approximate occlusion for topmost windows')
  controller.dispose()
  assert.equal(body.listenerCount('blur'), 0)
  assert.equal(body.destroyed, true)
  assert.equal(chat.destroyed, true)
  assert.equal(main.visible, false, 'quit disposal must not flash the normal window')
  await assert.rejects(controller.enter(), /disposed/)
})

test('clickthrough targets only the calling pet window, forwards mouse movement, validates arguments and resets on exit', async () => {
  const { main, controller } = petController()
  const entering = controller.enter()
  const [body, chat] = FakeWindow.created.slice(1)
  body.emit('ready-to-show'); chat.emit('ready-to-show')
  await entering
  assert.throws(() => controller.setMousePassthrough(main.webContents, true), /only available to desktop pet windows/)
  assert.throws(() => controller.setMousePassthrough(new FakeContents(), true), /only available to desktop pet windows/)
  for (const invalid of [undefined, null, 0, 1, 'true', {}]) {
    assert.throws(() => controller.setMousePassthrough(chat.webContents, invalid), /boolean/)
  }
  assert.deepEqual(controller.setMousePassthrough(chat.webContents, true), { ignoring: true })
  assert.deepEqual(chat.mousePassthrough, [{ ignore: true, options: { forward: true } }])
  assert.equal(body.mousePassthrough.length, 0)
  controller.setMousePassthrough(chat.webContents, false)
  controller.setMousePassthrough(body.webContents, true)
  controller.exit()
  assert.deepEqual(body.mousePassthrough.at(-1), { ignore: false, options: { forward: true } })
  assert.deepEqual(chat.mousePassthrough.at(-1), { ignore: false, options: { forward: true } })
  assert.equal(main.mousePassthrough.length, 0)
  assert.throws(() => controller.setMousePassthrough(chat.webContents, true), /only available to desktop pet windows/)
  controller.dispose()
})

test('Windows native occlusion helper is hidden, streams transitions, falls back on failure and is stopped on cleanup', () => {
  const body = new FakeWindow()
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), killed: false, kill() { this.killed = true } })
  const changes: boolean[] = []
  let spawnOptions: Record<string, unknown> | undefined
  let arguments_: string[] = []
  const stop = watchOcclusion(body, (value: boolean) => changes.push(value), {
    platform: 'win32', processId: 54321,
    spawnProcess: (executable: string, args: string[], options: Record<string, unknown>) => {
      assert.equal(executable, 'powershell.exe')
      arguments_ = args; spawnOptions = options
      return child
    },
  })
  assert.equal(spawnOptions?.windowsHide, true)
  const command = Buffer.from(arguments_[arguments_.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le')
  assert.ok(command.includes("-Handle '12345' -OwnerProcessId 54321"))
  child.stdout.emit('data', Buffer.from('1\n0'))
  child.stdout.emit('data', Buffer.from('\n'))
  assert.deepEqual(changes, [true, false])
  child.stdout.emit('data', Buffer.from('1\n'))
  assert.equal(changes.at(-1), true)
  child.emit('exit', 1)
  assert.equal(child.killed, true)
  assert.equal(changes.at(-1), false, 'native helper failure clears stale occlusion instead of guessing from focus')
  body.emit('blur')
  assert.equal(changes.at(-1), false)
  stop()
  assert.equal(body.listenerCount('blur'), 0)
  const length = changes.length
  child.stdout.emit('data', Buffer.from('0\n'))
  assert.equal(changes.length, length)
})

test('shared memory serializes atomic writes, broadcasts only to peers, deduplicates echoes and imports centrally', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'neon-pet-memory-'))
  t.after(async () => {
    assert.ok(root.startsWith(join(tmpdir(), 'neon-pet-memory-')))
    await rm(root, { recursive: true, force: true })
  })
  const handlers = new Map<string, (event?: unknown, value?: unknown) => Promise<unknown>>()
  const appEvents = new Map<string, (event: { preventDefault: () => void }) => void>()
  const shortcuts = new Map<string, () => void>()
  let quitCalls = 0
  const main = new FakeWindow()
  const body = new FakeWindow()
  const chat = new FakeWindow()
  const imported = join(root, 'import.json')
  const exported = join(root, 'export.json')
  const context = createContext({
    require: (name: string) => name === 'electron' ? {
      app: {
        whenReady: () => new Promise(() => {}), getPath: () => root,
        on: (event: string, handler: (event: { preventDefault: () => void }) => void) => appEvents.set(event, handler),
        quit: () => { quitCalls += 1 },
      },
      globalShortcut: {
        register: (key: string, handler: () => void) => { shortcuts.set(key, handler); return true },
        unregister: (key: string) => shortcuts.delete(key),
        unregisterAll() {},
      },
      ipcMain: { handle: (name: string, handler: (event?: unknown, value?: unknown) => Promise<unknown>) => handlers.set(name, handler) },
      dialog: {
        showOpenDialog: async () => ({ canceled: false, filePaths: [imported] }),
        showSaveDialog: async () => ({ canceled: false, filePath: exported }),
      },
    } : require(name),
    process: { argv: [], env: {}, cwd: () => root, pid: 12345 }, Buffer, console,
    fakeMain: main,
    fakePet: { dispose() {}, windows: () => [body, chat], isKnownSender: (sender: unknown) => [main, body, chat].some((window) => window.webContents === sender), state: () => ({ active: false, occluded: false }) },
  })
  runInContext(await readFile(new URL('../electron/main.cjs', import.meta.url), 'utf8'), context)
  runInContext('mainWindow = fakeMain; desktopPet = fakePet', context)
  const previousState = context.fakePet.state
  context.fakePet.state = () => ({ active: true })
  main.focused = body.focused = chat.focused = false
  runInContext('registerVisibilityShortcut()', context)
  assert.equal(shortcuts.has('Control+Q'), false)
  const press = shortcuts.get('Shift+Q')!
  press()
  assert.ok([main, body, chat].every(window => !window.visible && !window.destroyed))
  press()
  assert.ok(body.visible && chat.visible && !main.visible)
  context.fakePet.state = previousState
  const previousWindows = context.fakePet.windows
  context.fakePet.windows = () => []
  main.show()
  press()
  assert.equal(main.visible, false)
  press()
  assert.equal(main.visible, true)
  assert.equal(shortcuts.get('Shift+Q'), press)
  context.fakePet.windows = previousWindows
  const save = handlers.get('memory:save')!
  const load = handlers.get('memory:load')!
  assert.equal(await load(), null)
  const states = Array.from({ length: 8 }, (_, index) => ({ personas: [], messages: [{ id: `reply-${index}` }], affinities: { nori: index }, affinityVersion: 1 }))
  const saves = states.map((state) => save({ sender: main.webContents }, state))
  let preventedQuit = false
  appEvents.get('before-quit')!({ preventDefault: () => { preventedQuit = true } })
  assert.equal(preventedQuit, true, 'quit waits for all pending memory writes')
  await Promise.all(saves)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(quitCalls, 1)
  assert.deepEqual(plain(await load()), states.at(-1))
  assert.deepEqual(JSON.parse(await readFile(join(root, 'neon-soul-memory.json'), 'utf8')), states.at(-1))
  assert.equal(main.webContents.sent.length, 0)
  assert.equal(body.webContents.sent.length, 8)
  assert.deepEqual(plain(chat.webContents.sent.map(({ value }) => value)), states)
  assert.ok(chat.webContents.sent.every(({ metadata }) => (metadata as { kind: string }).kind === 'live'))
  await save({ sender: body.webContents }, states.at(-1))
  assert.equal(chat.webContents.sent.length, 8, 'applying a peer update cannot echo it back')
  assert.throws(() => handlers.get('pet:get-state')!({ sender: new FakeContents() }), /NEON_SOUL window/)
  assert.deepEqual(await handlers.get('pet:get-state')!({ sender: chat.webContents }), { active: false, occluded: false })
  const replacement = { personas: [{ id: 'nori' }], messages: [], affinities: { nori: 73 }, affinityVersion: 1 }
  await writeFile(imported, JSON.stringify(replacement))
  await handlers.get('memory:import')!({ sender: body.webContents })
  assert.deepEqual(plain(await load()), replacement)
  assert.equal(main.webContents.sent.at(-1)?.channel, 'memory:updated')
  assert.deepEqual(plain(main.webContents.sent.at(-1)?.value), replacement)
  assert.deepEqual(plain(main.webContents.sent.at(-1)?.metadata), { kind: 'import' })
  assert.deepEqual(plain(chat.webContents.sent.at(-1)?.metadata), { kind: 'import' })
  const beforeImportEcho = chat.webContents.sent.length
  await save({ sender: body.webContents }, replacement)
  assert.equal(chat.webContents.sent.length, beforeImportEcho, 'the importer applying its result must not echo a live update')
  await handlers.get('memory:export')!({}, states[0])
  assert.deepEqual(JSON.parse(await readFile(exported, 'utf8')), replacement)
  await writeFile(imported, '{broken')
  await assert.rejects(handlers.get('memory:import')!({ sender: body.webContents }))
  assert.deepEqual(plain(await load()), replacement)
})

test('preload exposes flat pet and memory APIs with removable listeners and payload-only callbacks', async () => {
  const invokes: Array<{ channel: string; value: unknown }> = []
  const renderer = Object.assign(new EventEmitter(), { invoke: async (channel: string, value: unknown) => { invokes.push({ channel, value }); return channel } })
  let bridge: Record<string, (...args: unknown[]) => unknown> = {}
  const context = createContext({
    process: { platform: 'win32' },
    require: () => ({
      ipcRenderer: renderer,
      contextBridge: { exposeInMainWorld: (_name: string, value: typeof bridge) => { bridge = value } },
    }),
  })
  runInContext(await readFile(new URL('../electron/preload.cjs', import.meta.url), 'utf8'), context)
  assert.equal(await bridge.enterPetMode(), 'pet:enter')
  assert.equal(await bridge.exitPetMode(), 'pet:exit')
  assert.equal(await bridge.getPetState(), 'pet:get-state')
  assert.equal(await bridge.setPetMousePassthrough(true), 'pet:set-mouse-passthrough')
  assert.deepEqual(invokes.at(-1), { channel: 'pet:set-mouse-passthrough', value: true })
  assert.equal(await bridge.scanPetScreen('zh'), 'pet:scan-screen')
  assert.deepEqual(invokes.at(-1), { channel: 'pet:scan-screen', value: 'zh' })
  for (const [method, channel] of [['onPetStateChanged', 'pet:state'], ['onMemoryUpdated', 'memory:updated'], ['onExportRequest', 'memory:export-request']]) {
    let received: unknown
    let metadata: unknown
    const unsubscribe = bridge[method]((value: unknown, context: unknown) => { received = value; metadata = context }) as () => void
    const payload = { active: true }
    const context = method === 'onMemoryUpdated' ? { kind: 'live' } : undefined
    renderer.emit(channel, { untrustedEvent: true }, payload, context)
    assert.equal(received, payload)
    assert.equal(metadata, context)
    unsubscribe()
    assert.equal(renderer.listenerCount(channel), 0)
  }
})
