const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { createPetScanController } = require('../electron/pet-scan.cjs')

function mockScan(options = {}) {
  const windows = []
  const calls = []
  const displays = [
    { id: 40, bounds: { x: -1280, y: 0, width: 1280, height: 800 }, scaleFactor: 1.5 },
    { id: 82, bounds: { x: 0, y: 0, width: 2560, height: 1440 }, scaleFactor: 1.5 },
  ]
  const screen = Object.assign(new EventEmitter(), {
    getAllDisplays: () => displays,
    getCursorScreenPoint: () => ({ x: 100, y: 100 }),
    getDisplayNearestPoint: () => displays[1],
  })

  function resultImage(size) {
    return {
      isEmpty: () => false,
      getSize: () => size,
      toPNG: () => Buffer.from('png'),
      toJPEG: () => Buffer.from('jpeg'),
      resize: (newSize) => {
        calls.push(['resize', newSize])
        return resultImage(newSize)
      },
      crop: (rect) => {
        assert.ok(windows.every((window) => window.isDestroyed()))
        calls.push(['crop', size, rect])
        return resultImage({ width: rect.width, height: rect.height })
      },
    }
  }

  const sources = [
    { id: 'screen:0:0', display_id: '82', thumbnail: resultImage({ width: 3840, height: 2160 }) },
    { id: 'screen:1:0', display_id: '40', thumbnail: resultImage({ width: 1920, height: 1200 }) },
  ]
  const desktopCapturer = {
    async getSources(config) {
      assert.equal(windows.filter((window) => !window.isDestroyed()).length, 0)
      calls.push(['capture', config])
      await options.captureDelay
      return sources
    },
  }

  class BrowserWindow extends EventEmitter {
    constructor(config) {
      super()
      this.config = config
      this.webContents = Object.assign(new EventEmitter(), { mainFrame: {}, setWindowOpenHandler: () => {} })
      this.destroyed = false
      windows.push(this)
    }
    setAlwaysOnTop() {}
    removeMenu() {}
    loadFile(file, config) { calls.push(['load', file, config]) }
    show() { calls.push(['show', this.config.x]) }
    showInactive() { calls.push(['inactive', this.config.x]) }
    isDestroyed() { return this.destroyed }
    destroy() { this.destroyed = true; this.emit('closed') }
    event() { return { sender: this.webContents, senderFrame: this.webContents.mainFrame } }
  }

  return { controller: createPetScanController({ BrowserWindow, desktopCapturer, screen }), calls, windows, screen }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

test('freezes both displays, waits until every overlay is ready, and crops only the selected display', async () => {
  const { controller, calls, windows } = mockScan()
  const sender = new EventEmitter()
  const result = controller.scan(sender, 'zh')
  await flush()

  assert.deepEqual(calls[0], ['capture', { types: ['screen'], thumbnailSize: { width: 3840, height: 2160 } }])
  assert.equal(windows.length, 2)
  assert.equal(windows[0].config.x, -1280)
  assert.ok(windows.every((window) => window.config.show === false && window.config.webPreferences.sandbox))
  assert.deepEqual(calls[1][2], { query: { locale: 'zh' } })
  assert.throws(() => controller.getFrame({ sender, senderFrame: {} }), /overlay is unavailable/)
  assert.match(controller.getFrame(windows[0].event()), /^data:image\/jpeg;base64,/)

  controller.showWhenReady(windows[0].event())
  assert.deepEqual(calls.map(([action]) => action), ['capture', 'load', 'load'])
  controller.showWhenReady(windows[1].event())
  assert.deepEqual(calls.slice(-2), [['inactive', -1280], ['show', 0]])

  controller.select(windows[0].event(), { left: 0.125, top: 0.1, right: 0.5, bottom: 0.6 })
  assert.deepEqual(await result, { image: 'data:image/png;base64,cG5n' })
  assert.deepEqual(calls.at(-1), ['crop', { width: 1920, height: 1200 }, { x: 240, y: 120, width: 720, height: 600 }])
  assert.equal(sender.listenerCount('destroyed'), 0)
})

test('cleans up on cancel and supports a new scan with a bounded result', async () => {
  const { controller, calls, windows, screen } = mockScan()
  const sender = new EventEmitter()
  const cancelled = controller.scan(sender, 'en')
  await flush()
  await assert.rejects(controller.scan(sender, 'en'), /already open/)
  controller.select(windows[0].event(), null)
  assert.equal(await cancelled, null)
  assert.ok(windows.every((window) => window.isDestroyed()))
  assert.equal(screen.listenerCount('display-metrics-changed'), 0)

  const result = controller.scan(sender, 'en')
  await flush()
  controller.select(windows[3].event(), { left: 0, top: 0, right: 1, bottom: 1 })
  assert.match((await result).image, /^data:image\/png;base64,/)
  assert.deepEqual(calls.at(-1), ['resize', { width: 1800, height: 1013 }])
})

test('cancels an in-flight screen capture when leaving pet mode', async () => {
  let captured
  const captureDelay = new Promise((resolve) => { captured = resolve })
  const { controller, windows } = mockScan({ captureDelay })
  const sender = new EventEmitter()
  const result = controller.scan(sender, 'en')
  sender.emit('destroyed')
  assert.equal(await result, null)
  captured()
  await flush()
  assert.equal(windows.length, 0)
})
