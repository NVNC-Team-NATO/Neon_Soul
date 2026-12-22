import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startHomeLife } from '../server/home-life.js'

test('one entry per launch, bounded continuity and offline fallback', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'nori-life-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'life.json')
  let calls = 0
  for (let i = 0; i < 4; i++) {
    const life = startHomeLife(file, async input => {
      calls++
      const data = JSON.parse(input)
      assert.equal(data.近期生活.length, i)
      if (!i) assert.equal(data.上次在线, null)
      return 'activity-' + i
    })
    assert.match(await life.prompt(), new RegExp('activity-' + i))
    await life.prompt()
    life.stop()
  }
  assert.equal(calls, 4)
  const failed = startHomeLife(file, async () => { throw Error('offline') })
  assert.match(await failed.prompt(), /activity-3/)
  assert.doesNotMatch(await failed.prompt(), /activity-0/)
  failed.stop()
})

test('elapsed time reaches generator and a late result cannot undo clear', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'nori-clear-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'life.json')
  writeFileSync(file, JSON.stringify({last: Date.now() - 3600000, entries: []}))
  let elapsed = 0
  const life = startHomeLife(file, async input => {
    elapsed = JSON.parse(input).间隔秒数
    return 'late'
  })
  life.clear()
  assert.ok(elapsed >= 3600)
  assert.equal(await life.prompt(), '')
  life.stop()
  const restarted = startHomeLife(file)
  assert.equal(await restarted.prompt(), '')
  restarted.stop()
})
