import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { parse } from 'dotenv'
import type { RunningServer } from '../server/index.ts'

const originalFetch = globalThis.fetch
const originalEnvironment = {
  key: process.env.DEEPSEEK_API_KEY,
  model: process.env.DEEPSEEK_MODEL,
  config: process.env.NEON_SOUL_CONFIG_PATH,
}
const requests: Record<string, unknown>[] = []
let running: RunningServer
let directory: string
let configPath: string

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'neon-soul-model-settings-'))
  configPath = join(directory, 'test.env')
  process.env.NEON_SOUL_CONFIG_PATH = configPath
  process.env.DEEPSEEK_API_KEY = 'test-key-not-a-real-credential'
  delete process.env.DEEPSEEK_MODEL
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url === 'https://api.deepseek.com/models') {
      return Response.json({ object: 'list', data: [{ id: 'deepseek-flash', object: 'model', owned_by: 'deepseek' }] })
    }
    assert.equal(url, 'https://api.deepseek.com/chat/completions', 'tests must never contact a real provider')
    const raw = typeof init?.body === 'string' ? init.body : input instanceof Request ? await input.text() : ''
    const body = JSON.parse(raw) as Record<string, unknown>
    requests.push(body)
    return Response.json({
      id: 'test-model-completion', object: 'chat.completion', created: 0, model: body.model,
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'Model selection works.' } }],
    })
  }
  const { startServer } = await import('../server/index.ts')
  running = await startServer({ port: 0, configPath })
})

after(async () => {
  if (running) await new Promise<void>((resolve, reject) => running.server.close((error) => error ? reject(error) : resolve()))
  globalThis.fetch = originalFetch
  for (const [key, value] of [
    ['DEEPSEEK_API_KEY', originalEnvironment.key],
    ['DEEPSEEK_MODEL', originalEnvironment.model],
    ['NEON_SOUL_CONFIG_PATH', originalEnvironment.config],
  ]) {
    if (value === undefined) delete process.env[key!]
    else process.env[key!] = value
  }
  if (configPath) await rm(configPath, { force: true })
  if (directory) await rmdir(directory)
})

const saveModel = (model: unknown) => originalFetch(`${running.url}/api/settings/deepseek`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: running.url },
  body: JSON.stringify({ model }),
})

const nextReply = () => originalFetch(`${running.url}/api/chat`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ systemPrompt: 'A helpful companion.', messages: [{ role: 'user', content: 'Hello.' }] }),
})

test('an unconfigured model defaults to the current official Flash alias without returning credentials', async () => {
  const response = await originalFetch(`${running.url}/api/settings/deepseek`)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { configured: true, model: 'deepseek-flash' })
})

test('saving either preset persists it and the next real API request uses exactly that selected model', async () => {
  for (const model of ['deepseek-flash', 'deepseek-v4-pro']) {
    const saved = await saveModel(model)
    assert.equal(saved.status, 200)
    assert.deepEqual(await saved.json(), { configured: true, model })
    assert.deepEqual(await (await originalFetch(`${running.url}/api/settings/deepseek`)).json(), { configured: true, model })
    assert.deepEqual(await (await originalFetch(`${running.url}/api/health`)).json(), { configured: true, model })
    assert.equal(parse(await readFile(configPath, 'utf8')).DEEPSEEK_MODEL, model)
    const reply = await nextReply()
    assert.equal(reply.status, 200)
    assert.equal((await reply.json()).model, model)
    assert.equal(requests.at(-1)?.model, model)
    assert.deepEqual(requests.at(-1)?.thinking, { type: 'disabled' }, 'current tool history must remain valid without provider reasoning state')
  }
})

test('custom namespaced and deliberate legacy model IDs are retained rather than rejected or replaced by a preset', async () => {
  for (const model of ['provider/model-2026:variant@fast+v1', 'deepseek-chat', 'deepseek-reasoner']) {
    assert.equal((await saveModel(` ${model} `)).status, 200)
    assert.equal(parse(await readFile(configPath, 'utf8')).DEEPSEEK_MODEL, model)
    assert.deepEqual(await (await originalFetch(`${running.url}/api/settings/deepseek`)).json(), { configured: true, model })
    const reply = await nextReply()
    assert.equal(reply.status, 200)
    assert.equal((await reply.json()).model, model)
    assert.equal(requests.at(-1)?.model, model)
    assert.equal(Object.hasOwn(requests.at(-1)!, 'thinking'), false, 'custom model providers keep control over their own parameters')
  }
})

test('invalid model submissions leave the saved and active model intact', async () => {
  assert.equal((await saveModel('deepseek-v4-pro')).status, 200)
  const persisted = await readFile(configPath, 'utf8')
  for (const model of ['', '   ', 'model with spaces', 'bad\nmodel', 'x'.repeat(201), 42, null, {}, ['deepseek-flash']]) {
    assert.equal((await saveModel(model)).status, 400)
    assert.equal(await readFile(configPath, 'utf8'), persisted)
    assert.deepEqual(await (await originalFetch(`${running.url}/api/settings/deepseek`)).json(), { configured: true, model: 'deepseek-v4-pro' })
  }
  assert.equal((await nextReply()).status, 200)
  assert.equal(requests.at(-1)?.model, 'deepseek-v4-pro')
})
