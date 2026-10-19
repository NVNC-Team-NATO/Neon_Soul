import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Live2DEngine } from '../src/live2d/engine.js'

/** Exercise the public engine with a canvas, without loading a model or a browser. */
function createCanvasSession(t, cssWidth = 400, cssHeight = 600) {
  const previousGlobals = new Map()
  const install = (name, value) => {
    previousGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
  }
  const scheduled = new Map()
  const allocations = []
  const viewports = []
  let nextFrame = 0
  let timestamp = 0
  let width = 300
  let height = 150
  let lostContexts = 0
  let coreLog
  let engine
  const document = { hidden: false }
  const gl = {
    COLOR_BUFFER_BIT: 0x4000,
    viewport: (...values) => viewports.push(values),
    clearColor() {},
    clear() {},
    isContextLost: () => false,
    getExtension: (name) => name === 'WEBGL_lose_context'
      ? { loseContext: () => { lostContexts += 1 } }
      : null,
  }
  const canvas = Object.assign(new EventTarget(), {
    getContext: (name) => name === 'webgl' ? gl : null,
    getBoundingClientRect: () => ({ width: cssWidth, height: cssHeight }),
  })
  Object.defineProperties(canvas, {
    clientWidth: { get: () => cssWidth },
    clientHeight: { get: () => cssHeight },
    width: {
      get: () => width,
      set: (value) => { width = value; allocations.push(['width', value]) },
    },
    height: {
      get: () => height,
      set: (value) => { height = value; allocations.push(['height', value]) },
    },
  })

  // These Core APIs initialize the real Framework; no model or rendering APIs are stubbed.
  install('Live2DCubismCore', {
    Logging: {
      csmGetLogFunction: () => coreLog,
      csmSetLogFunction: (callback) => { coreLog = callback },
    },
    Version: { csmGetVersion: () => 0x05000000 },
    Memory: { initializeAmountOfMemory() {} },
  })
  install('window', { location: new URL('http://localhost/') })
  install('document', document)
  install('requestAnimationFrame', (callback) => {
    const id = ++nextFrame
    scheduled.set(id, callback)
    return id
  })
  install('cancelAnimationFrame', (id) => scheduled.delete(id))
  t.after(() => {
    try {
      engine?.dispose()
    } finally {
      for (const [name, descriptor] of previousGlobals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor)
        else delete globalThis[name]
      }
    }
  })

  engine = Live2DEngine.create({ logging: 'off' })
  const session = engine.createSession({
    canvas,
    render: { maxResolution: 1200 },
    input: { enableDrag: false, enableTap: false },
  })
  session.start()

  return {
    canvas,
    document,
    session,
    engine,
    allocations,
    viewports,
    pendingFrames: () => scheduled.size,
    lostContexts: () => lostContexts,
    resize: (nextWidth, nextHeight) => { cssWidth = nextWidth; cssHeight = nextHeight },
    frame: () => {
      assert.equal(scheduled.size, 1, 'the active session must have exactly one scheduled frame')
      const [id, callback] = scheduled.entries().next().value
      scheduled.delete(id)
      timestamp += 16
      callback(timestamp)
    },
    assertBuffer: (expectedWidth, expectedHeight) => {
      assert.deepEqual([canvas.width, canvas.height], [expectedWidth, expectedHeight])
      assert.deepEqual(viewports.at(-1), [0, 0, expectedWidth, expectedHeight])
      assert.equal(canvas.width / canvas.height, cssWidth / cssHeight, 'buffer must preserve the CSS aspect ratio')
    },
  }
}

test('updates the drawing buffer and WebGL viewport after normal, wide, and narrow CSS resizes', (t) => {
  const canvas = createCanvasSession(t)
  canvas.frame()
  canvas.assertBuffer(800, 1200)

  canvas.resize(900, 450)
  canvas.frame()
  canvas.assertBuffer(1200, 600)

  canvas.resize(200, 800)
  canvas.frame()
  canvas.assertBuffer(300, 1200)
  assert.equal(canvas.viewports.length, 3)
})

test('does not reallocate the drawing buffer when its target dimensions remain unchanged', (t) => {
  const canvas = createCanvasSession(t)
  canvas.frame()
  const allocations = canvas.allocations.length
  const viewports = canvas.viewports.length
  for (let frame = 0; frame < 8; frame += 1) canvas.frame()

  // A different CSS size with the same aspect needs the same backing buffer.
  canvas.resize(800, 1200)
  canvas.frame()
  canvas.assertBuffer(800, 1200)
  assert.equal(canvas.allocations.length, allocations)
  assert.equal(canvas.viewports.length, viewports)
  assert.ok(canvas.session.framesRendered > 0, 'unchanged buffers must continue rendering')
})

test('defers initial allocation for zero CSS dimensions and initializes after they become available', (t) => {
  const canvas = createCanvasSession(t, 0, 0)
  canvas.frame()
  canvas.frame()
  assert.equal(canvas.allocations.length, 0)
  assert.equal(canvas.viewports.length, 0)
  assert.deepEqual([canvas.canvas.width, canvas.canvas.height], [300, 150])

  canvas.resize(400, 600)
  canvas.frame()
  canvas.assertBuffer(800, 1200)
})

test('preserves valid dimensions while hidden or zero-sized and follows the restored CSS size', (t) => {
  const canvas = createCanvasSession(t)
  canvas.frame()
  const allocations = canvas.allocations.length
  const viewports = canvas.viewports.length

  canvas.document.hidden = true
  canvas.resize(900, 450)
  canvas.frame()
  canvas.frame()
  assert.equal(canvas.allocations.length, allocations)
  assert.equal(canvas.viewports.length, viewports)

  canvas.document.hidden = false
  canvas.resize(0, 0)
  canvas.frame()
  assert.equal(canvas.allocations.length, allocations)
  assert.equal(canvas.viewports.length, viewports)
  assert.deepEqual([canvas.canvas.width, canvas.canvas.height], [800, 1200])

  canvas.resize(900, 450)
  canvas.frame()
  canvas.assertBuffer(1200, 600)

  canvas.resize(0, 450)
  canvas.frame()
  assert.deepEqual([canvas.canvas.width, canvas.canvas.height], [1200, 600])
  canvas.resize(200, 800)
  canvas.frame()
  canvas.assertBuffer(300, 1200)
  assert.ok(canvas.allocations.every(([, value]) => Number.isFinite(value) && value > 0))
})

test('honors setResolution after initialization and keeps the chosen limit across CSS resizes', (t) => {
  const canvas = createCanvasSession(t)
  canvas.frame()
  canvas.session.setResolution(600)
  canvas.frame()
  canvas.assertBuffer(400, 600)

  const allocations = canvas.allocations.length
  canvas.session.setResolution(600)
  canvas.frame()
  assert.equal(canvas.allocations.length, allocations)

  canvas.resize(900, 450)
  canvas.frame()
  canvas.assertBuffer(600, 300)
})

test('destroy cancels the outstanding animation frame and cannot restart a released canvas', (t) => {
  const canvas = createCanvasSession(t)
  canvas.frame()
  assert.equal(canvas.pendingFrames(), 1)

  canvas.session.destroy()
  assert.equal(canvas.pendingFrames(), 0)
  assert.equal(canvas.lostContexts(), 1)
  canvas.session.start()
  assert.equal(canvas.pendingFrames(), 0)
  canvas.session.destroy()
  canvas.engine.dispose()
  assert.equal(canvas.pendingFrames(), 0)
  assert.equal(canvas.lostContexts(), 1, 'destroy and engine disposal must be idempotent')
})
