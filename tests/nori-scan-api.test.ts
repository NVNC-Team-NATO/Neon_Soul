import assert from 'node:assert/strict'
import { mkdtemp, rm, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import type { RunningServer } from '../server/index.ts'

const originalFetch = globalThis.fetch
const originalEnvironment = {
  DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
  DEEPSEEK_MODEL: process.env.DEEPSEEK_MODEL,
  NEON_SOUL_CONFIG_PATH: process.env.NEON_SOUL_CONFIG_PATH,
}
const screenshot = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfX0AAAAASUVORK5CYII='
const providerRequests: { body: Record<string, unknown>; authorization: string | null }[] = []
let providerReply = ' Visible text and an open dialog. '
let running: RunningServer
let directory: string
let configPath: string

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'neon-soul-nori-scan-'))
  configPath = join(directory, 'test.env')
  process.env.NEON_SOUL_CONFIG_PATH = configPath
  process.env.DEEPSEEK_API_KEY = ''
  process.env.DEEPSEEK_MODEL = 'deepseek-v4-pro'
  globalThis.fetch = async (input, init) => {
    assert.equal(input instanceof Request ? input.url : String(input), 'https://api.deepseek.com/chat/completions')
    const raw = typeof init?.body === 'string' ? init.body : input instanceof Request ? await input.text() : ''
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    providerRequests.push({ body: JSON.parse(raw), authorization: headers.get('authorization') })
    return Response.json({ choices: [{ message: { content: providerReply } }] })
  }
  const { startServer } = await import('../server/index.ts')
  running = await startServer({ port: 0, configPath })
})

after(async () => {
  if (running) await new Promise<void>((resolve, reject) => running.server.close((error) => error ? reject(error) : resolve()))
  globalThis.fetch = originalFetch
  for (const [key, value] of Object.entries(originalEnvironment)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  if (configPath) await rm(configPath, { force: true })
  if (directory) await rmdir(directory)
})

const scan = (image: unknown, locale = 'en') => originalFetch(`${running.url}/api/nori/scan`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image, locale }),
})

test('scan requires a configured key and rejects unsupported, malformed, or oversized images', async () => {
  assert.equal((await scan(screenshot)).status, 503)
  assert.equal(providerRequests.length, 0)

  const configured = await originalFetch(`${running.url}/api/settings/deepseek`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: running.url },
    body: JSON.stringify({ apiKey: 'test-scan-key', model: 'deepseek-v4-pro' }),
  })
  assert.equal(configured.status, 200)

  for (const image of [null, 'https://example.com/screenshot.png', 'data:image/png;base64,SGVsbG8=', 'data:image/jpeg;base64,', `${screenshot}${'A'.repeat(8 * 1024 * 1024)}`]) {
    assert.equal((await scan(image)).status, 400)
  }
  assert.equal(providerRequests.length, 0)
})

test('scan sends the selected image and locale to Flash using the saved key without changing the chat model', async () => {
  const response = await scan(screenshot, 'zh')
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { content: 'Visible text and an open dialog.' })
  const sent = providerRequests.at(-1)!
  assert.equal(sent.authorization, 'Bearer test-scan-key')
  assert.equal(sent.body.model, 'deepseek-flash')
  assert.deepEqual(sent.body.thinking, { type: 'disabled' })
  assert.equal(Object.hasOwn(sent.body, 'tools'), false)
  const messages = sent.body.messages as { role: string; content: unknown }[]
  assert.deepEqual(messages.map(({ role }) => role), ['system', 'user'])
  assert.deepEqual(messages[1].content, [
    { type: 'text', text: '用简体中文简要分析我刚框选的画面。' },
    { type: 'image_url', image_url: { url: screenshot, detail: 'high' } },
  ])
  assert.deepEqual(await (await originalFetch(`${running.url}/api/health`)).json(), { configured: true, model: 'deepseek-v4-pro' })
})

test('an empty scan response is reported as a provider failure', async () => {
  providerReply = ' '
  const response = await scan(screenshot)
  assert.equal(response.status, 502)
  assert.deepEqual(await response.json(), { error: 'DeepSeek returned no scan analysis.' })
})
