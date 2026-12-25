import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('idle sharing uses only the home journal and respects silence without retries', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'nori-idle-'))
  const fetchLocal = globalThis.fetch
  const prior = { ...process.env }
  t.after(async () => {
    globalThis.fetch = fetchLocal
    for (const key of ['DEEPSEEK_API_KEY', 'DEEPSEEK_MODEL', 'NEON_SOUL_CONFIG_PATH']) {
      if (prior[key] === undefined) delete process.env[key]
      else process.env[key] = prior[key]
    }
    await rm(dir, { recursive: true, force: true })
  })
  process.env.NEON_SOUL_CONFIG_PATH = join(dir, 'fake.env')
  process.env.DEEPSEEK_API_KEY = 'test-only'
  process.env.DEEPSEEK_MODEL = 'deepseek-flash'
  const requests: Record<string, unknown>[] = []
  let answer = JSON.stringify({
    story: '看漫画',
    agenda: ['吃早饭', '看漫画', '散步'],
    diary: '书签找到了。',
    goal: '读完第一册',
  })
  globalThis.fetch = async (_, init) => {
    requests.push(JSON.parse(String(init?.body)))
    return Response.json({
      id: 'stub',
      object: 'chat.completion',
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: answer } }],
    })
  }
  const { startServer } = await import('../server/index.ts')
  const api = await startServer({ port: 0, lifeFile: join(dir, 'life.json') })
  t.after(() => new Promise<void>((resolve) => api.server.close(() => resolve())))
  assert.match(await api.life!.prompt(), /书签/)
  assert.equal(requests.length, 1)
  async function idle(text: string) {
    answer = text
    const response = await fetchLocal(api.url + '/api/nori/idle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale: 'zh', messages: ['private-chat'] }),
    })
    return (await response.json()).content
  }
  assert.equal(await idle('SKIP'), null)
  assert.equal(await idle('怎么还没回我'), null)
  assert.equal(await idle('[[bond:care]]'), null)
  assert.equal(await idle('书签居然夹在封底。'), '书签居然夹在封底。')
  assert.equal(requests.length, 5)
  for (const request of requests) {
    assert.match(JSON.stringify(request.messages), /海底大房子.*落地窗外是海水/)
    assert.doesNotMatch(JSON.stringify(request.messages), /海边|海风/)
  }
  for (const request of requests.slice(1)) {
    assert.equal(request.tools, undefined)
    assert.match(JSON.stringify(request.messages), /书签/)
    assert.doesNotMatch(JSON.stringify(request.messages), /private-chat/)
  }
  api.life!.clear()
  assert.equal(await idle('late'), null)
  assert.equal(requests.length, 5)
})
