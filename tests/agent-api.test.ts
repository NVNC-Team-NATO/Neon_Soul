import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import type { RunningServer } from '../server/index.ts'
import { runAgentTask, type AgentReply, type AgentToolCall, type AgentTurn } from '../src/agent.ts'

const originalFetch = globalThis.fetch
const originalKey = process.env.DEEPSEEK_API_KEY
const originalConfig = process.env.NEON_SOUL_CONFIG_PATH
let running: RunningServer
const requests: Record<string, unknown>[] = []
let finishReason = 'stop'
let content = 'Hello.'
let toolCalls: AgentToolCall[] = []
let pendingResponse: ((signal: AbortSignal | null | undefined) => Promise<Response>) | undefined

before(async () => {
  process.env.DEEPSEEK_API_KEY = 'test-key-not-a-real-credential'
  process.env.NEON_SOUL_CONFIG_PATH = join(tmpdir(), `neon-soul-test-${randomUUID()}.env`)
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    assert.equal(url, 'https://api.deepseek.com/chat/completions')
    const body = typeof init?.body === 'string' ? init.body : input instanceof Request ? await input.text() : ''
    requests.push(JSON.parse(body))
    if (pendingResponse) return pendingResponse(init?.signal ?? (input instanceof Request ? input.signal : undefined))
    return Response.json({
      id: 'test-completion', object: 'chat.completion', created: 0, model: 'test-model',
      choices: [{ index: 0, finish_reason: finishReason, message: { role: 'assistant', content, tool_calls: toolCalls } }],
    })
  }
  const { startServer } = await import('../server/index.ts')
  running = await startServer({ port: 0 })
})

after(async () => {
  globalThis.fetch = originalFetch
  if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY
  else process.env.DEEPSEEK_API_KEY = originalKey
  if (originalConfig === undefined) delete process.env.NEON_SOUL_CONFIG_PATH
  else process.env.NEON_SOUL_CONFIG_PATH = originalConfig
  if (running) await new Promise<void>((resolve, reject) => running.server.close((error) => error ? reject(error) : resolve()))
})

const chat = (body: Record<string, unknown>) => originalFetch(`${running.url}/api/chat`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ systemPrompt: 'You are a helpful construct.', ...body }),
})

test('does not set an output cap and exposes provider truncation', async () => {
  finishReason = 'length'
  content = '长'.repeat(12_000)
  const response = await chat({ messages: [{ role: 'user', content: 'Hello.' }] })
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.equal(result.finishReason, 'length')
  assert.equal(result.content, content)
  assert.equal('max_tokens' in requests.at(-1)!, false)
  assert.equal('max_completion_tokens' in requests.at(-1)!, false)
})

test('forces workspace inspection only initially, not on every tool round', async () => {
  finishReason = 'stop'
  content = 'Done.'
  const first = { role: 'user', content: 'Generate project code.' }
  assert.equal((await chat({ workspaceActive: true, messages: [first] })).status, 200)
  assert.deepEqual(requests.at(-1)?.tool_choice, { type: 'function', function: { name: 'list_workspace_files' } })
  assert.equal((await chat({
    workspaceActive: true,
    messages: [
      first,
      { role: 'assistant', content: null, tool_calls: [{ id: 'scan', type: 'function', function: { name: 'list_workspace_files', arguments: '{"path":"."}' } }] },
      { role: 'tool', tool_call_id: 'scan', content: '{"files":[]}' },
    ],
  })).status, 200)
  assert.equal(requests.at(-1)?.tool_choice, 'auto')
})

test('forces the first workspace scan with prior chat history and leaves tool and continuation rounds automatic', async () => {
  const history: AgentTurn[] = [
    { role: 'user', content: 'I am learning TypeScript.' },
    { role: 'assistant', content: 'We can practice together.' },
  ]
  let round = 0
  const inspected: string[] = []
  try {
    const result = await runAgentTask({
      prompt: 'Generate project code.',
      history,
      signal: new AbortController().signal,
      request: async (turns) => {
        const currentRound = round++
        assert.deepEqual(turns.slice(0, history.length), history)
        finishReason = currentRound === 1 ? 'length' : currentRound < 3 ? 'tool_calls' : 'stop'
        content = currentRound === 1 ? 'Project progress: ' : currentRound === 3 ? 'done.' : ''
        toolCalls = currentRound === 0 || currentRound === 2 ? [{
          id: `history-scan-${currentRound}`,
          type: 'function',
          function: { name: 'list_workspace_files', arguments: '{"path":"."}' },
        }] : []
        const response = await chat({
          messages: turns,
          workspaceActive: true,
          initialRound: currentRound === 0,
        })
        assert.equal(response.status, 200, await response.clone().text())
        assert.deepEqual(requests.at(-1)?.tool_choice, currentRound === 0
          ? { type: 'function', function: { name: 'list_workspace_files' } }
          : 'auto')
        return await response.json() as AgentReply
      },
      runTool: async (call) => { inspected.push(call.id); return '{"files":[]}' },
      onWorking: () => {},
      onContent: () => {},
    })
    assert.equal(result, 'Project progress: done.')
    assert.equal(round, 4)
    assert.deepEqual(inspected, ['history-scan-0', 'history-scan-2'])
  } finally {
    toolCalls = []
  }
})

test('explicit follow-up round overrides the legacy single-message workspace heuristic', async () => {
  finishReason = 'stop'
  content = 'Done.'
  const response = await chat({
    workspaceActive: true,
    initialRound: false,
    messages: [{ role: 'user', content: 'Continue writing the project code.' }],
  })
  assert.equal(response.status, 200)
  assert.equal(requests.at(-1)?.tool_choice, 'auto')
})

test('describes the active permission mode without changing the available tools', async () => {
  finishReason = 'stop'
  content = 'Done.'
  const messages = [{ role: 'user', content: 'Hello.' }]
  for (const mode of ['ask', 'full-access', 'invalid']) {
    const response = await chat({ workspaceActive: true, workspacePermissionMode: mode, messages })
    assert.equal(response.status, 200)
    const sent = requests.at(-1)!
    const system = (sent.messages as Array<{ content: string }>)[0].content
    assert.ok(system.includes(mode === 'full-access'
      ? 'AGENT PERMISSIONS: FULL ACCESS.'
      : 'AGENT PERMISSIONS: ASK FOR APPROVAL.'))
    if (mode === 'full-access') assert.ok(system.includes('Do not ask for repeated permission.'))
    const names = (sent.tools as Array<{ function: { name: string } }>).map((tool) => tool.function.name)
    assert.ok(names.includes('read_workspace_file'))
    assert.ok(!names.some((name) => name.includes('permission')))
  }
  const response = await chat({ workspaceActive: false, workspacePermissionMode: 'full-access', messages })
  assert.equal(response.status, 200)
  const system = (requests.at(-1)!.messages as Array<{ content: string }>)[0].content
  assert.ok(system.includes('WORKSPACE STATUS: INACTIVE.'))
  assert.ok(!system.includes('AGENT PERMISSIONS: FULL ACCESS.'))
})

test('accepts long assistant history and rejects invalid history instead of silently restarting', async () => {
  const response = await chat({
    messages: [
      { role: 'user', content: 'Explain.' },
      { role: 'assistant', content: 'x'.repeat(12_000) },
      { role: 'user', content: 'Continue.' },
    ],
  })
  assert.equal(response.status, 200)
  const count = requests.length
  assert.equal((await chat({
    messages: [{ role: 'invalid', content: 'broken' }],
    operatorInput: 'Do not restart this task.',
  })).status, 400)
  assert.equal(requests.length, count)
})

test('completes a desktop file task after a directory listing larger than 3,000 characters', async () => {
  const listing = JSON.stringify({
    files: Array.from({ length: 300 }, (_, index) => ({
      name: `example-${index}.txt`, path: `Desktop/example-${index}.txt`, type: 'file',
    })),
  })
  assert.ok(listing.length > 3_000)
  assert.ok(listing.length < 90_000)
  let round = 0
  const writes: string[] = []
  const chunks = ['<!doctype html><html>', '<body>Calculator</body></html>']
  try {
    const result = await runAgentTask({
      prompt: 'Create a calculator on Desktop.',
      signal: new AbortController().signal,
      request: async (turns) => {
        const current = round++
        finishReason = current < 3 ? 'tool_calls' : 'stop'
        content = current < 3 ? '' : 'Calculator created.'
        toolCalls = current < 3 ? [{
          id: `call-${current}`,
          type: 'function',
          function: current === 0
            ? { name: 'list_workspace_files', arguments: '{"path":"Desktop"}' }
            : { name: 'write_workspace_file', arguments: JSON.stringify({ path: 'Desktop/calculator.html', content: chunks[current - 1], append: current > 1 }) },
        }] : []
        const response = await chat({ messages: turns, workspaceActive: true })
        assert.equal(response.status, 200, await response.clone().text())
        const reply: AgentReply = await response.json()
        return reply
      },
      runTool: async (call) => {
        if (call.function.name === 'list_workspace_files') return listing
        const args = JSON.parse(call.function.arguments)
        assert.equal(args.append, writes.length > 0)
        writes.push(args.content)
        return '{"written":true}'
      },
      onWorking: () => {},
      onContent: () => {},
    })
    assert.equal(result, 'Calculator created.')
    assert.deepEqual(writes, chunks)
    assert.equal(round, 4)
    const submittedMessages = JSON.stringify(requests.at(-1)?.messages)
    assert.ok(submittedMessages.includes('example-299.txt'))
  } finally {
    toolCalls = []
  }
})

test('accepts more than 200 messages and 120,000 characters of tool history', async () => {
  const messages: Array<Record<string, unknown>> = [{ role: 'user', content: 'Inspect Desktop.' }]
  for (let index = 0; index < 101; index += 1) {
    const id = `history-${index}`
    messages.push(
      { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'list_workspace_files', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: id, content: 'x'.repeat(1_500) },
    )
  }
  assert.ok(messages.length > 200)
  assert.ok(JSON.stringify(messages).length > 120_000)
  const response = await chat({
    systemPrompt: 'S'.repeat(15_000),
    messages,
  })
  assert.equal(response.status, 200)
  const sent = requests.at(-1)!.messages as Array<Record<string, unknown>>
  assert.equal(sent.length, messages.length + 1)
  assert.equal((sent.at(-1)?.content as string).length, 1_500)
  assert.equal((requests.at(-1)!.messages as Array<Record<string, unknown>>)[0].role, 'system')
})

test('accepts request context larger than the former 1 MB body cap', async () => {
  const longInput = 'x'.repeat(1_100_000)
  const response = await chat({ messages: [{ role: 'user', content: longInput }] })
  assert.equal(response.status, 200)
  const sent = requests.at(-1)!.messages as Array<Record<string, unknown>>
  assert.equal((sent.at(-1)?.content as string).length, longInput.length)
})

test('aborts provider generation when the client cancels', { timeout: 10_000 }, async () => {
  let started: () => void = () => {}
  let aborted: () => void = () => {}
  const providerStarted = new Promise<void>((resolve) => { started = resolve })
  const providerAborted = new Promise<void>((resolve) => { aborted = resolve })
  pendingResponse = (signal) => new Promise<Response>((_resolve, reject) => {
    assert.ok(signal)
    signal.addEventListener('abort', () => {
      aborted()
      reject(new DOMException('Canceled', 'AbortError'))
    }, { once: true })
    started()
  })
  const aborter = new AbortController()
  try {
    const response = originalFetch(`${running.url}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: aborter.signal,
      body: JSON.stringify({ systemPrompt: 'Test', messages: [{ role: 'user', content: 'Wait.' }] }),
    })
    const rejected = assert.rejects(response, { name: 'AbortError' })
    await providerStarted
    aborter.abort()
    await rejected
    await providerAborted
  } finally {
    aborter.abort()
    pendingResponse = undefined
  }
})
