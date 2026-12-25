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

test('daily plan is stable, and a brief absence is not a long reunion', async () => {
  const { routine } = await import('../server/home-life.js')
  const now = new Date(2026, 1, 3, 2).getTime()
  assert.equal(routine(now,120).event, routine(now+36000000,90000).event)
  assert.match(routine(now,120).reunion,/几分钟/)
  assert.match(routine(now,259200).reunion,/久别/)
  assert.match(routine(now,120).activity,/睡/)
})

test('a second launch keeps the first day plan and diary, clearing removes both',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'nori-agenda-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'home.json')
  const first=startHomeLife(file,async()=>JSON.stringify({story:'在看书',goal:'翻完旧漫画',agenda:['读书','做饭','洗碗'],diary:'找到了旧书。'}))
  assert.match(await first.prompt(),/翻完旧漫画/)
  first.stop()
  let context=''
  const next=startHomeLife(file,async input=>{
    context=input
    return JSON.stringify({story:'合上书',goal:'新目标',agenda:['a','b','c'],diary:'新日记'})
  })
  const prompt=await next.prompt()
  assert.match(context,/翻完旧漫画/)
  assert.doesNotMatch(prompt,/找到了旧书/)
  assert.match(next.readPage().text ?? '', /找到了旧书/)
  assert.match(prompt,/合上书/)
  assert.doesNotMatch(prompt,/新目标|新日记/)
  next.clear()
  assert.equal(await next.prompt(),'')
  next.stop()
})
