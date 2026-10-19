import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createContext, runInContext } from 'node:vm'

test('desktop IPC appends large files in order and preserves write safeguards', async () => {
  const root = await mkdtemp(join(tmpdir(), 'neon-soul-write-'))
  const require = createRequire(import.meta.url)
  const handlers = new Map<string, (event: unknown, request: unknown) => Promise<unknown>>()
  const context = createContext({
    require: (name: string) => name === 'electron' ? {
      app: { whenReady: () => new Promise(() => {}), on: () => {}, getPath: () => root },
      ipcMain: { handle: (name: string, handler: (event: unknown, request: unknown) => Promise<unknown>) => handlers.set(name, handler) },
    } : require(name),
    process: { argv: [], env: { NEON_SOUL_WORKSPACE_ROOT: root }, cwd: () => root },
    Buffer, console,
  })
  try {
    const source = await readFile(new URL('../electron/main.cjs', import.meta.url), 'utf8')
    runInContext(source, context)
    await runInContext('initializeWorkspace()', context)
    const write = handlers.get('workspace:write-file')!
    const chunk = '中文\n'.repeat(2_000)
    for (let index = 0; index < 12; index += 1) {
      await write(null, { relativePath: 'large.txt', content: chunk, append: index > 0 })
    }
    const result = await readFile(join(root, 'large.txt'), 'utf8')
    assert.equal(result, chunk.repeat(12))
    assert.ok(Buffer.byteLength(result, 'utf8') > 100_000)
    await write(null, { relativePath: 'large.txt', content: 'replacement' })
    assert.equal(await readFile(join(root, 'large.txt'), 'utf8'), 'replacement')
    await assert.rejects(write(null, { relativePath: 'missing.txt', content: 'x', append: true }), /ENOENT/)
    await assert.rejects(write(null, { relativePath: 'large.txt', content: 'x', append: 'true' }), /boolean/)
    await assert.rejects(write(null, { relativePath: '.env', content: 'x', append: true }), /Credential/)
    await assert.rejects(write(null, { relativePath: '..\\outside.txt', content: 'x', append: true }), /outside/)
    await assert.rejects(write(null, { relativePath: 'large.txt', content: 'x'.repeat(100_001), append: true }), /100 KB/)
    assert.equal(await readFile(join(root, 'large.txt'), 'utf8'), 'replacement')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
