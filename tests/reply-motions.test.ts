import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import type { Live2DModel, MotionStep } from '../src/live2d/engine.js'
import { ExpressionManager, type ExpressionSnapshot } from '../src/live2d/expression-manager.ts'
import {
  appendedConstructReplies, isReplyMotion, REPLY_MOTIONS,
  ReplyMotionController, type ReplyMotionName,
} from '../src/live2d/reply-motions.ts'

type Playback = Parameters<Live2DModel['startMotion']>[0]

function playback() {
  const calls: Playback[] = []
  const idles: Array<MotionStep | MotionStep[]> = []
  const changes: Array<ReplyMotionName | null> = []
  const controller = new ReplyMotionController((motion) => changes.push(motion))
  controller.attach({
    setIdleSequence: (steps) => idles.push(steps),
    startMotion: (options) => calls.push(options),
  })
  return { controller, calls, idles, changes }
}

describe('native Nori reply motion mapping', () => {
  test('maps every supported action to its actual shipped native reaction file', () => {
    const model: { FileReferences: { Motions: Record<string, Array<{ File: string }>> } } = JSON.parse(
      readFileSync(new URL('../public/ARGNori_web/ARGNori.model3.json', import.meta.url), 'utf8'),
    )
    const files = {
      nod: '02_Nod', shake: '03_ShakeHead', excited: '04_WakuWaku',
      angry: '05_Angry', troubled: '06_Troubled', dizzy: '07_Dizzy',
    }
    assert.equal(Object.keys(REPLY_MOTIONS).length, model.FileReferences.Motions.Reactions.length)
    for (const [name, step] of Object.entries(REPLY_MOTIONS)) {
      const file = model.FileReferences.Motions[step.group][step.index].File
      assert.equal(file, `motions/${files[name as ReplyMotionName]}.motion3.json`)
      const motion = JSON.parse(readFileSync(new URL(`../public/ARGNori_web/${file}`, import.meta.url), 'utf8'))
      assert.ok(motion.Meta.Duration > 0)
      assert.ok(motion.Curves.length > 0)
      assert.equal(isReplyMotion(name), true)
    }
  })

  test('rejects unsupported, inherited, malformed and nonstring actions', () => {
    for (const value of ['hug', 'idle', 'Nod', ' nod ', '', 'constructor', '__proto__', null, 0, {}]) {
      assert.equal(isReplyMotion(value), false, String(value))
    }
  })
})

describe('reply motion playback priority and lifetime', () => {
  test('plays exactly once, clears active telemetry on finish and keeps configured idle', () => {
    const { controller, calls, idles, changes } = playback()
    assert.deepEqual(idles, [{ group: 'Idle', index: 0, loop: true }])
    assert.equal(controller.request('nod'), true)
    assert.deepEqual(calls[0].steps, { group: 'Reactions', index: 0, loop: false })
    assert.equal(controller.snapshot(), 'nod')
    calls[0].onFinish?.()
    assert.equal(controller.snapshot(), null)
    assert.deepEqual(changes, ['nod', null])
    assert.equal(calls.length, 1, 'the native engine resumes idle after onFinish')
    controller.dispose()
  })

  test('automatic expression callbacks do not overwrite a live reaction with idle', () => {
    const { controller, calls, idles } = playback()
    controller.request('excited')
    controller.updateExpression({ expression: '13_Happy', mode: 'automatic' })
    controller.updateExpression({ expression: '07_Smile', mode: 'automatic' })
    assert.equal(calls.length, 1)
    assert.equal(controller.snapshot(), 'excited')
    assert.deepEqual(idles.at(-1), { group: 'Idle', index: 0, loop: true })
    controller.dispose()
  })

  test('manual choices and head pats cancel reactions, suppress replies and never replay them later', () => {
    for (const snapshot of [
      { expression: '03_Angry', mode: 'manual' },
      { expression: '13_Happy', mode: 'head-pat' },
    ] satisfies ExpressionSnapshot[]) {
      const { controller, calls } = playback()
      controller.request('nod')
      const finish = calls[0].onFinish
      controller.updateExpression(snapshot)
      assert.equal(controller.snapshot(), null)
      assert.deepEqual(calls.at(-1)?.steps, { group: 'Idle', index: 0, loop: true })
      assert.equal(controller.request('shake'), false)
      controller.updateExpression({ expression: '00_Default', mode: 'automatic' })
      finish?.()
      assert.equal(calls.length, 2)
      assert.equal(controller.snapshot(), null)
      controller.dispose()
    }
  })

  test('sleep interrupts with sleep idle and waking restores regular idle', () => {
    const { controller, calls, idles } = playback()
    controller.request('troubled')
    controller.updateExpression({ expression: 'Sleep', mode: 'automatic' })
    assert.deepEqual(calls.at(-1)?.steps, { group: 'Idle', index: 1, loop: true })
    assert.deepEqual(idles.at(-1), { group: 'Idle', index: 1, loop: true })
    assert.equal(controller.request('excited'), false)
    controller.updateExpression({ expression: '00_Default', mode: 'automatic' })
    assert.deepEqual(calls.at(-1)?.steps, { group: 'Idle', index: 0, loop: true })
    controller.dispose()
  })

  test('a Sleep reply suppresses reactions immediately while its expression is still queued', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
    const { controller, calls, idles } = playback()
    const manager = new ExpressionManager((next) => controller.updateExpression(next))
    t.after(() => { manager.dispose(); controller.dispose() })
    manager.request('07_Smile')
    controller.request('nod', '07_Smile')
    const staleFinish = calls[0].onFinish
    t.mock.timers.tick(1_000)
    manager.request('Sleep')
    assert.equal(manager.snapshot().expression, '07_Smile', 'Sleep is waiting for the previous expression')
    assert.equal(controller.request('excited', 'Sleep'), false)
    assert.equal(controller.snapshot(), null)
    assert.deepEqual(calls.at(-1)?.steps, { group: 'Idle', index: 0, loop: true })
    t.mock.timers.tick(2_000)
    assert.equal(manager.snapshot().expression, 'Sleep')
    assert.deepEqual(idles.at(-1), { group: 'Idle', index: 1, loop: true })
    assert.deepEqual(calls.at(-1)?.steps, { group: 'Idle', index: 1, loop: true })
    assert.equal(calls.filter(({ steps }) => !Array.isArray(steps) && steps.group === 'Reactions').length, 1)
    staleFinish?.()
    assert.equal(controller.snapshot(), null)
  })

  test('an ongoing pointer or keyboard head pat takes priority before the pat completes', () => {
    const { controller, calls } = playback()
    controller.request('angry')
    controller.setHeadPatActive(true)
    assert.equal(controller.snapshot(), null)
    assert.equal(controller.request('dizzy'), false)
    controller.setHeadPatActive(false)
    assert.equal(calls.length, 2)
    assert.equal(controller.request('nod'), true)
    controller.dispose()
  })

  test('reduced motion cancels active playback and suppresses future native reactions', () => {
    const { controller, calls } = playback()
    controller.request('dizzy')
    controller.setReducedMotion(true)
    assert.equal(controller.snapshot(), null)
    assert.equal(controller.request('angry'), false)
    controller.setReducedMotion(false)
    assert.equal(calls.length, 2, 'unblocking does not replay suppressed replies')
    controller.dispose()
  })

  test('a replaced motion cannot clear the currently playing reaction through a stale finish', () => {
    const { controller, calls, changes } = playback()
    controller.request('nod')
    controller.request('shake')
    calls[0].onFinish?.()
    assert.equal(controller.snapshot(), 'shake')
    assert.deepEqual(changes, ['nod', 'shake'])
    calls[1].onFinish?.()
    assert.equal(controller.snapshot(), null)
    controller.dispose()
  })

  test('unloaded or disposed models never receive playback and late completions are ignored', () => {
    const unloaded = new ReplyMotionController(() => assert.fail('unloaded model must stay silent'))
    assert.equal(unloaded.request('nod'), false)
    unloaded.dispose()
    const { controller, calls, changes, idles } = playback()
    controller.request('nod')
    controller.dispose()
    const before = { calls: calls.length, changes: changes.length, idles: idles.length }
    calls[0].onFinish?.()
    controller.cancel()
    controller.updateExpression({ expression: 'Sleep', mode: 'manual' })
    controller.setHeadPatActive(true)
    controller.setReducedMotion(true)
    assert.equal(controller.request('excited'), false)
    assert.deepEqual({ calls: calls.length, changes: changes.length, idles: idles.length }, before)
  })
})

describe('new reply selection', () => {
  const greeting = { id: 'greeting', sender: 'construct', motion: 'nod' }
  const operator = { id: 'question', sender: 'operator' }
  const reply = { id: 'reply', sender: 'construct', motion: 'excited' }

  test('does not animate initial, imported, replaced or already observed history', () => {
    assert.deepEqual(appendedConstructReplies([greeting, operator, reply], []), [])
    assert.deepEqual(appendedConstructReplies([greeting, operator, reply], [greeting, operator, reply]), [])
    assert.deepEqual(appendedConstructReplies([greeting, operator, reply], [{ ...greeting, id: 'old-vault' }]), [])
  })

  test('animates only new construct messages, once per message id', () => {
    assert.deepEqual(appendedConstructReplies([greeting, operator], [greeting]), [])
    assert.deepEqual(appendedConstructReplies([greeting, operator, reply, reply], [greeting]), [reply])
    assert.deepEqual(appendedConstructReplies([greeting, operator, greeting], [greeting]), [])
  })
})
