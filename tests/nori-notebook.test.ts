import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  linkSync,
  unlinkSync,
  mkdirSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { NoriNotebook, shelves } from '../server/nori-notebook.js'
import { startHomeLife } from '../server/home-life.js'

function temporary(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'nori-notebook-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
const day = {
  story: '翻漫画',
  agenda: ['做饭', '看书', '打游戏'],
  goal: '读一卷',
  diary: '窗外有一条蓝色小鱼。',
}

test('creates dated UTF-8 Notepad pages with BOM and Windows newlines without replacing owner files', (t) => {
  const notebook = new NoriNotebook(temporary(t))
  const root = notebook.folder()
  assert.deepEqual(readdirSync(root).sort(), [...shelves].sort())
  const time = new Date(2026, 0, 4, 12).getTime()
  const first = join(root, 'Diary', '2026-01-04.txt')
  writeFileSync(first, 'owner')
  const id = notebook.write('Diary', '日记\n第二行🐟', time)
  assert.equal(id, 'Diary/2026-01-04-001.txt')
  assert.equal(readFileSync(first, 'utf8'), 'owner')
  assert.equal(readFileSync(join(root, id), 'utf8'), '\uFEFF2026-01-04\r\n\r\n日记\r\n第二行🐟\r\n')
  assert.equal(notebook.write('Diary', '下一篇', time), 'Diary/2026-01-04-002.txt')
  assert.throws(() => notebook.read('Diary/2026-01-04.txt'))
  for (const kind of shelves) {
    const page = notebook.write(kind, 'another page', time)
    assert.match(notebook.read(page), /another page/)
  }
})

test('old stories migrate once, chat pages survive restart, a reset forgets but preserves local files', async (t) => {
  const file = join(temporary(t), 'life.json')
  const at = Date.now()
  writeFileSync(
    file,
    JSON.stringify({ last: at, days: [{ ...day, at }], entries: [{ at, story: day.story }] }),
  )
  const first = startHomeLife(file)
  assert.equal(first.pages().length, 1)
  const original = first.pages()[0]
  const next = first.writePage('Diary', '新的事情。')
  const note = first.writePage('Notes', '写个备忘。')
  assert.match(first.readPage().text!, /新的事情/)
  first.stop()
  assert.doesNotMatch(readFileSync(file, 'utf8'), /蓝色小鱼|新的事情|写个备忘/)
  const second = startHomeLife(file)
  assert.deepEqual(second.pages(), [original, next, note])
  assert.match(second.readPage(original).text!, /蓝色小鱼/)
  assert.match(second.readPage(note).text!, /写个备忘/)
  assert.doesNotMatch(await second.prompt(), /蓝色小鱼|写个备忘|新的事情/)
  second.clear()
  second.stop()
  const third = startHomeLife(file)
  assert.deepEqual(third.pages(), [])
  assert.equal(third.readPage().found, false)
  assert.throws(() => third.readPage(note))
  assert.match(readFileSync(join(third.folder(), next), 'utf8'), /新的事情/)
  assert.notEqual(third.writePage('Diary', '重新开始'), original)
  third.stop()
})
test('an ordinary day can keep its plans without creating a diary entry', async (t) => {
  const file = join(temporary(t), 'life.json')
  const life = startHomeLife(file, async () => JSON.stringify({ ...day, diary: '' }))
  assert.match(await life.prompt(), /读一卷/)
  assert.deepEqual(life.pages(), [])
  assert.deepEqual(readdirSync(join(life.folder(), 'Diary')), [])
  life.stop()
})
test('reject invalid arguments and redirection via a linked directory or hardlinked file', (t) => {
  const dir = temporary(t)
  const book = new NoriNotebook(dir)
  const root = book.folder()
  for (const shelf of ['../', '..\\Desktop', 'C:\\', 'Diary/../Notes', '', null, {}, 'constructor'])
    assert.throws(() => book.write(shelf, 'x'))
  for (const text of [' ', '\0', '[[bond:promise]]', 'a'.repeat(2401), {}])
    assert.throws(() => book.write('Diary', text))
  for (const id of ['Diary/../../test.txt', '../test.txt', 'Diary/2026-03-02.txt:stream'])
    assert.throws(() => book.read(id))
  const external = join(dir, 'other')
  mkdirSync(external)
  const linked = join(root, 'Notes')
  rmSync(linked, { recursive: true })
  symlinkSync(external, linked, 'junction')
  assert.throws(() => book.write('Notes', 'x'))
  assert.deepEqual(readdirSync(external), [])
  const id = book.write('Diary', 'test')
  const file = join(root, id)
  unlinkSync(file)
  writeFileSync(join(external, 'text.txt'), 'outside')
  linkSync(join(external, 'text.txt'), file)
  assert.throws(() => book.read(id))
})
test('late startup result cannot create a text file after a reset', async (t) => {
  const life = startHomeLife(join(temporary(t), 'life.json'), async () => JSON.stringify(day))
  life.clear()
  await life.prompt()
  assert.deepEqual(readdirSync(join(life.folder(), 'Diary')), [])
  life.stop()
})

test('only intended letters appear directly in the current desktop mailbox', (t) => {
  const data = temporary(t)
  const desktop = join(temporary(t), '我的桌面')
  mkdirSync(desktop)
  const file = join(data, 'life.json')
  const life = startHomeLife(file, undefined, desktop)
  const mailbox = life.folder()
  assert.equal(mailbox, join(desktop, 'Nori'))
  for (const shelf of shelves.filter((s) => s !== 'Letters')) {
    const id = life.writePage(shelf, '私人记录')
    assert.match(readFileSync(join(data, 'Nori', id), 'utf8'), /私人记录/)
  }
  assert.deepEqual(readdirSync(mailbox), [])
  const letter = life.writePage('Letters', '今天那条小鱼又来了。')
  const second = life.writePage('Letters', '另一封')
  assert.notEqual(letter, second)
  assert.match(letter, /^来自 Nori 的信 - .*\.txt$/)
  assert.match(readFileSync(join(mailbox, letter), 'utf8'), /小鱼/)
  assert.deepEqual(readdirSync(mailbox).sort(), [letter, second].sort())
  assert.ok(!life.pages().includes(letter))
  life.stop()
  const next = startHomeLife(file, undefined, desktop)
  assert.match(next.readPage().text!, /私人记录/)
  assert.equal(readdirSync(mailbox).length, 2)
  next.stop()
})

test('legacy indexed desktop pages return to private storage once, without publishing drafts', (t) => {
  const data = temporary(t)
  const file = join(data, 'life.json')
  const desktop = temporary(t)
  const old = new NoriNotebook(desktop)
  const id = old.write('Diary', '旧日记')
  old.write('Letters', '旧草稿')
  writeFileSync(file, JSON.stringify({ desktopNotebook: true, pages: old.index() }))
  const next = startHomeLife(file, undefined, desktop)
  assert.match(next.readPage().text!, /旧日记/)
  assert.match(readFileSync(join(data, 'Nori', id), 'utf8'), /旧日记/)
  assert.equal(readdirSync(next.folder()).filter((name) => name.endsWith('.txt')).length, 0)
  next.stop()
  const restarted = startHomeLife(file, undefined, desktop)
  assert.equal(restarted.pages().length, 2)
  restarted.stop()
})
