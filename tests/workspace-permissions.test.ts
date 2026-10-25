import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createContext, runInContext } from 'node:vm'

type IpcHandler = (event: unknown, request?: unknown) => unknown
type WorkspaceStatus = { permissionMode: string; roots: string[]; root: string; selected: boolean }
type FileResult = { path: string; content: string }
type ListingResult = { files: Array<{ name: string; path: string; type: string }> }

async function createFixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'neon-soul-permissions-'))
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const workspace = join(root, 'workspace')
  const outside = join(root, 'outside')
  const home = join(root, 'home')
  const userData = join(root, 'user-data')
  await Promise.all([workspace, outside, home, userData, join(home, 'Documents')].map((directory) => mkdir(directory, { recursive: true })))
  await Promise.all([
    writeFile(join(workspace, 'inside.txt'), 'inside'),
    writeFile(join(workspace, '.env'), 'SYNTHETIC_FIXTURE=inside'),
    writeFile(join(outside, 'note.txt'), 'outside'),
    writeFile(join(outside, '.env'), 'SYNTHETIC_FIXTURE=outside'),
    writeFile(join(home, 'home-note.txt'), 'home fixture'),
  ])
  const configPath = join(userData, 'neon-soul-permissions.json')
  const source = await readFile(new URL('../electron/main.cjs', import.meta.url), 'utf8')

  async function load() {
    const handlers = new Map<string, IpcHandler>()
    const spawned: Array<{ executable: string; args: string[]; options: { cwd: string; windowsHide: boolean } }> = []
    const require = createRequire(import.meta.url)
    const context = createContext({
      require: (name: string) => {
        if (name === 'electron') return {
          app: {
            whenReady: () => new Promise(() => {}), on: () => {},
            getPath: (key: string) => {
              if (key === 'home') return home
              if (key === 'userData') return userData
              throw new Error(`Unexpected app path: ${key}`)
            },
          },
          ipcMain: { handle: (name: string, handler: IpcHandler) => handlers.set(name, handler) },
        }
        if (name === 'node:child_process') return {
          spawn: (executable: string, args: string[], options: { cwd: string; windowsHide: boolean }) => {
            spawned.push({ executable, args, options })
            const child = Object.assign(new EventEmitter(), {
              stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => {},
            })
            queueMicrotask(() => {
              child.stdout.emit('data', Buffer.from('mock output'))
              child.emit('close', 0)
            })
            return child
          },
        }
        return require(name)
      },
      process: { argv: [], env: { NEON_SOUL_WORKSPACE_ROOT: workspace }, cwd: () => workspace, pid: process.pid },
      Buffer, console, setTimeout, clearTimeout,
    })
    runInContext(source, context)
    await runInContext('initializeWorkspace()', context)
    return {
      spawned,
      async invoke<T = unknown>(channel: string, request?: unknown): Promise<T> {
        const handler = handlers.get(channel)
        assert.ok(handler, `Missing IPC handler: ${channel}`)
        return await handler(null, request) as T
      },
    }
  }
  return { workspace, outside, home, configPath, load }
}

test('agent permissions default to ask and retain workspace and credential boundaries', async (t) => {
  const fixture = await createFixture(t)
  const { invoke } = await fixture.load()
  const status = await invoke<WorkspaceStatus>('workspace:get')
  assert.equal(status.permissionMode, 'ask')
  assert.equal(status.selected, true)
  assert.ok(status.roots.includes('CURRENT_PROJECT'))
  assert.ok(!status.roots.includes('Home'))
  assert.ok(!status.roots.includes('FileSystem'))
  assert.equal((await invoke<FileResult>('workspace:read-file', 'inside.txt')).content, 'inside')
  await assert.rejects(invoke('workspace:read-file', join(fixture.outside, 'note.txt')), /relative workspace path/)
  await assert.rejects(invoke('workspace:read-file', '../outside/note.txt'), /outside/)
  await assert.rejects(invoke('workspace:list-files', '../outside'), /outside/)
  await assert.rejects(invoke('workspace:read-file', '.env'), /Credential/)
  await assert.rejects(invoke('workspace:write-file', { relativePath: '.env', content: 'changed' }), /Credential/)
})

test('full access is saved, restored and allows fixture paths outside the workspace', async (t) => {
  const fixture = await createFixture(t)
  const { invoke } = await fixture.load()
  const status = await invoke<WorkspaceStatus>('workspace:set-permission-mode', 'full-access')
  assert.equal(status.permissionMode, 'full-access')
  assert.ok(status.roots.includes('Home'))
  assert.ok(status.roots.includes('FileSystem'))
  assert.deepEqual(JSON.parse(await readFile(fixture.configPath, 'utf8')), { permissionMode: 'full-access' })

  assert.equal((await invoke<FileResult>('workspace:read-file', join(fixture.outside, 'note.txt'))).content, 'outside')
  assert.equal((await invoke<FileResult>('workspace:read-file', '../outside/note.txt')).content, 'outside')
  assert.equal((await invoke<FileResult>('workspace:read-file', 'Home/home-note.txt')).content, 'home fixture')
  const listed = await invoke<ListingResult>('workspace:list-files', fixture.outside)
  assert.ok(listed.files.some((file) => file.name === 'note.txt'))
  const roots = await invoke<ListingResult>('workspace:list-files', '.')
  assert.ok(roots.files.some((file) => file.name === 'Home'))
  assert.ok(roots.files.some((file) => file.name === 'FileSystem'))
  await invoke('workspace:write-file', { relativePath: join(fixture.outside, 'absolute-write.txt'), content: 'absolute write' })
  await invoke('workspace:write-file', { relativePath: '../outside/relative-write.txt', content: 'relative write' })
  assert.equal(await readFile(join(fixture.outside, 'absolute-write.txt'), 'utf8'), 'absolute write')
  assert.equal(await readFile(join(fixture.outside, 'relative-write.txt'), 'utf8'), 'relative write')
  await invoke('workspace:write-file', { relativePath: join(fixture.outside, '.env'), content: 'SYNTHETIC_FIXTURE=updated' })
  assert.equal((await invoke<FileResult>('workspace:read-file', '../outside/.env')).content, 'SYNTHETIC_FIXTURE=updated')
  await invoke('workspace:write-file', { relativePath: '.env', content: 'SYNTHETIC_FIXTURE=workspace-update' })
  assert.equal((await invoke<FileResult>('workspace:read-file', '.env')).content, 'SYNTHETIC_FIXTURE=workspace-update')

  const reloaded = await fixture.load()
  assert.equal((await reloaded.invoke<WorkspaceStatus>('workspace:get')).permissionMode, 'full-access')
})

test('switching back to ask restores restrictions and persists across reload', async (t) => {
  const fixture = await createFixture(t)
  const { invoke } = await fixture.load()
  await invoke('workspace:set-permission-mode', 'full-access')
  const status = await invoke<WorkspaceStatus>('workspace:set-permission-mode', 'ask')
  assert.equal(status.permissionMode, 'ask')
  assert.ok(!status.roots.includes('Home'))
  assert.ok(!status.roots.includes('FileSystem'))
  assert.deepEqual(JSON.parse(await readFile(fixture.configPath, 'utf8')), { permissionMode: 'ask' })
  await assert.rejects(invoke('workspace:read-file', '../outside/note.txt'), /outside/)
  await assert.rejects(invoke('workspace:write-file', { relativePath: '../outside/note.txt', content: 'blocked' }), /outside/)
  await assert.rejects(invoke('workspace:read-file', join(fixture.outside, 'note.txt')), /relative workspace path/)
  await assert.rejects(invoke('workspace:read-file', '.env'), /Credential/)
  await assert.rejects(invoke('workspace:write-file', { relativePath: '.env', content: 'blocked' }), /Credential/)
  assert.equal(await readFile(join(fixture.outside, 'note.txt'), 'utf8'), 'outside')
  const reloaded = await fixture.load()
  assert.equal((await reloaded.invoke<WorkspaceStatus>('workspace:get')).permissionMode, 'ask')
})

test('invalid permission modes reject without changing memory or saved settings', async (t) => {
  const fixture = await createFixture(t)
  const { invoke } = await fixture.load()
  await invoke('workspace:set-permission-mode', 'full-access')
  const saved = await readFile(fixture.configPath, 'utf8')
  for (const invalid of [undefined, null, '', 'FULL_ACCESS', 'full', true, { permissionMode: 'ask' }]) {
    await assert.rejects(invoke('workspace:set-permission-mode', invalid), /ask or full-access/)
    assert.equal((await invoke<WorkspaceStatus>('workspace:get')).permissionMode, 'full-access')
    assert.equal(await readFile(fixture.configPath, 'utf8'), saved)
  }
})

test('malformed or unsupported saved permissions fall back to ask', async (t) => {
  const fixture = await createFixture(t)
  for (const invalidConfig of ['{broken json', 'null', JSON.stringify({ permissionMode: 'unknown' }), JSON.stringify({})]) {
    await writeFile(fixture.configPath, invalidConfig)
    const { invoke } = await fixture.load()
    assert.equal((await invoke<WorkspaceStatus>('workspace:get')).permissionMode, 'ask')
    await assert.rejects(invoke('workspace:read-file', '../outside/note.txt'), /outside/)
  }
})

test('full access retains the 100 KB per-read and per-write limits', async (t) => {
  const fixture = await createFixture(t)
  const { invoke } = await fixture.load()
  await invoke('workspace:set-permission-mode', 'full-access')
  const oversized = 'x'.repeat(100_001)
  await writeFile(join(fixture.outside, 'large.txt'), oversized)
  await assert.rejects(invoke('workspace:read-file', join(fixture.outside, 'large.txt')), /100 KB/)
  await assert.rejects(invoke('workspace:write-file', { relativePath: join(fixture.outside, 'note.txt'), content: oversized }), /100 KB/)
  assert.equal(await readFile(join(fixture.outside, 'note.txt'), 'utf8'), 'outside')
})

test('commands remain hidden in ask and full-access modes without spawning a real process', async (t) => {
  const fixture = await createFixture(t)
  const { invoke, spawned } = await fixture.load()
  for (const mode of ['ask', 'full-access']) {
    await invoke('workspace:set-permission-mode', mode)
    const result = await invoke<{ exitCode: number; output: string }>('workspace:run-command', 'Write-Output fixture')
    assert.equal(result.exitCode, 0)
    assert.equal(result.output, 'mock output')
    const call = spawned.at(-1)!
    assert.equal(call.executable, 'powershell.exe')
    assert.ok(call.args.includes('-NonInteractive'))
    assert.equal(call.options.windowsHide, true)
    assert.equal(call.options.cwd, fixture.workspace)
  }
  assert.equal(spawned.length, 2)
})
