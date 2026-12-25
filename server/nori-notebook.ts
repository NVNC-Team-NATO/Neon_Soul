import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

export const shelves = ['Diary', 'Memories', 'Collections', 'Notes', 'Letters', 'Drawings'] as const
type Shelf = (typeof shelves)[number]
const isShelf = (s: unknown): s is Shelf => typeof s === 'string' && shelves.some((v) => s === v)
function isPage(id: unknown): id is string {
  if (typeof id !== 'string') return false
  const parts = id.split('/')
  return parts.length === 2 && isShelf(parts[0]) && /^\d{4}-\d\d-\d\d(?:-\d{3})?\.txt$/.test(parts[1])
}
const dateKey = (d: Date) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')

function directory(path: string) {
  try {
    mkdirSync(path, { mode: 0o700 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  const info = lstatSync(path)
  if (info.isSymbolicLink() || !info.isDirectory()) throw Error('Invalid notebook directory')
  return path
}

// Only notebook-created pages are addressable. Other files in the folder belong to the owner.
export class NoriNotebook {
  private readonly root: string
  private ids: string[] = []
  constructor(
    parent: string,
    private readonly desktop?: string,
  ) {
    this.root = join(parent, 'Nori')
  }
  mailbox() {
    return this.desktop ? directory(join(this.desktop, 'Nori')) : this.folder()
  }
  folder() {
    const root = directory(this.root)
    for (const shelf of shelves) directory(join(root, shelf))
    return root
  }
  restore(saved: unknown) {
    this.ids = Array.isArray(saved) ? [...new Set(saved.filter(isPage))] : []
  }
  index() {
    return [...this.ids]
  }
  recent() {
    const ids = this.ids.slice(-12)
    const diary = this.ids
      .slice()
      .reverse()
      .find((id) => id.startsWith('Diary/'))
    if (diary && !ids.includes(diary)) ids.unshift(diary)
    return ids
  }
  write(shelf: unknown, body: unknown, at = Date.now()) {
    if (
      !isShelf(shelf) ||
      typeof body !== 'string' ||
      !body.trim() ||
      body.length > 2400 ||
      /\0|\[\[/.test(body)
    )
      throw Error('Invalid notebook entry')
    const date = dateKey(new Date(at))
    const page = '\uFEFF' + date + '\r\n\r\n' + body.trim().replace(/\r\n?|\n/g, '\r\n') + '\r\n'
    return this.create(shelf, date, page, shelf === 'Letters' && !!this.desktop)
  }
  private create(shelf: string, date: string, page: string, deliver = false) {
    const dir = deliver ? this.mailbox() : directory(join(directory(this.root), shelf))
    for (let i = 0; i <= 999; i++) {
      const name =
        (deliver ? '来自 Nori 的信 - ' : '') +
        date +
        (i ? '-' + String(i).padStart(3, '0') : '') +
        '.txt'
      const id = shelf + '/' + name
      if (this.ids.includes(id)) continue
      try {
        writeFileSync(join(dir, name), page, { flag: 'wx', mode: 0o600 })
        if (deliver) return name
        this.ids.push(id)
        return id
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
    throw Error('Notebook daily limit reached')
  }
  copyFrom(previous: NoriNotebook) {
    const pending: string[] = []
    for (const id of previous.index()) {
      try {
        const [shelf, name] = id.split('/')
        this.create(shelf, name.slice(0, 10), previous.readFile(id))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') pending.push(id)
      }
    }
    return pending
  }
  read(id: unknown) {
    return this.readFile(id)
      .replace(/^\uFEFF/, '')
      .slice(0, 3000)
  }
  private readFile(id: unknown) {
    if (!isPage(id) || !this.ids.includes(id)) throw Error('Unknown notebook page')
    const [shelf, name] = id.split('/')
    const file = join(directory(join(directory(this.root), shelf)), name)
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 12_000)
      throw Error('Invalid notebook file')
    const fd = openSync(file, 'r')
    try {
      const actual = fstatSync(fd)
      if (actual.dev !== stat.dev || actual.ino !== stat.ino || actual.size > 12_000)
        throw Error('Notebook page changed')
      return readFileSync(fd, 'utf8')
    } finally {
      closeSync(fd)
    }
  }
}
