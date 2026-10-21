import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clampPetPosition, petCanvasPixel } from '../src/desktop-pet-layout.ts'

test('places the return menu inside a native chat window when right-clicked at the bottom right', () => {
  const position = clampPetPosition({ x: 379, y: 419 }, { width: 230, height: 46 }, { width: 380, height: 420 })
  assert.deepEqual(position, { x: 142, y: 366 })
  assert.ok(position.x >= 8 && position.y >= 8)
  assert.ok(position.x + 230 <= 372 && position.y + 46 <= 412)
})

test('keeps a model dragged beyond either viewport edge fully reachable', () => {
  const size = { width: 340, height: 600 }
  const viewport = { width: 1200, height: 800 }
  assert.deepEqual(clampPetPosition({ x: -500, y: -100 }, size, viewport), { x: 8, y: 8 })
  assert.deepEqual(clampPetPosition({ x: 1500, y: 900 }, size, viewport), { x: 852, y: 192 })
  assert.deepEqual(clampPetPosition({ x: 123, y: 89 }, size, viewport), { x: 123, y: 89 })
})

test('re-clamps an existing model position after a smaller viewport replaces the old one', () => {
  const prior = clampPetPosition({ x: 700, y: 140 }, { width: 240, height: 430 }, { width: 1200, height: 800 })
  assert.deepEqual(prior, { x: 700, y: 140 })
  assert.deepEqual(clampPetPosition(prior, { width: 240, height: 430 }, { width: 390, height: 600 }), { x: 142, y: 140 })
})

test('a popup larger than a tiny viewport starts at its visible origin instead of a negative coordinate', () => {
  assert.deepEqual(clampPetPosition({ x: 500, y: 500 }, { width: 230, height: 46 }, { width: 100, height: 40 }), { x: 0, y: 0 })
  assert.deepEqual(clampPetPosition({ x: 500, y: 500 }, { width: 230, height: 46 }, { width: 234, height: 50 }), { x: 2, y: 2 })
})

test('invalid pointer coordinates cannot produce an invisible NaN-positioned pet or popup', () => {
  const position = clampPetPosition({ x: Number.NaN, y: Number.POSITIVE_INFINITY }, { width: 240, height: 430 }, { width: 390, height: 600 })
  assert.deepEqual(position, { x: 8, y: 8 })
})

test('maps top-left CSS hit points into the bottom-left WebGL buffer when the canvas is scaled', () => {
  const bounds = { left: 100, top: 200, width: 200, height: 400 }
  const buffer = { width: 800, height: 1600 }
  assert.deepEqual(petCanvasPixel({ x: 100, y: 200 }, bounds, buffer), { x: 0, y: 1599 })
  assert.deepEqual(petCanvasPixel({ x: 150, y: 300 }, bounds, buffer), { x: 200, y: 1199 })
  assert.deepEqual(petCanvasPixel({ x: 299.99, y: 599.99 }, bounds, buffer), { x: 799, y: 0 })
})

test('never reads pixels outside the canvas, on its exclusive lower/right edge, or before it has a size', () => {
  const bounds = { left: 100, top: 200, width: 200, height: 400 }
  const buffer = { width: 800, height: 1600 }
  for (const point of [{ x: 99, y: 200 }, { x: 100, y: 199 }, { x: 300, y: 200 }, { x: 100, y: 600 }, { x: Number.NaN, y: 200 }]) {
    assert.equal(petCanvasPixel(point, bounds, buffer), null)
  }
  assert.equal(petCanvasPixel({ x: 100, y: 200 }, { ...bounds, width: 0 }, buffer), null)
  assert.equal(petCanvasPixel({ x: 100, y: 200 }, bounds, { width: 0, height: 0 }), null)
})
