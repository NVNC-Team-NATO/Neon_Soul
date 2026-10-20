import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runAgentTask, type AgentReply, type AgentToolCall, type AgentTurn } from '../src/agent.ts'

const call = (id: string): AgentToolCall => ({
  id, type: 'function', function: { name: 'write_workspace_file', arguments: JSON.stringify({ path: 'large.txt', content: id, append: id !== '0' }) },
})
const done: AgentReply = { content: 'Done.', toolCalls: [], finishReason: 'stop' }

test('continues long text without losing output or truncating continuation history', async () => {
  const chunks = ['甲'.repeat(10_000), '乙'.repeat(12_000), '结束']
  const progress: string[] = []
  let requests = 0
  const result = await runAgentTask({
    prompt: 'Write a long answer.',
    signal: new AbortController().signal,
    request: async (turns) => {
      assert.ok(JSON.stringify(turns).length < 90_500)
      const index = requests++
      if (index > 0) {
        assert.equal(turns.at(-1)?.role, 'user')
        assert.match(turns.at(-1)?.content ?? '', /Continue exactly/)
        assert.ok(turns.some((turn) => turn.role === 'assistant' && turn.content === chunks[0]))
      }
      return { content: chunks[index], toolCalls: [], finishReason: index < 2 ? 'length' : 'stop' }
    },
    runTool: async () => { throw new Error('Unexpected tool') },
    onWorking: () => {},
    onContent: (content) => progress.push(content),
  })
  assert.equal(requests, 3)
  assert.equal(result, chunks.join(''))
  assert.deepEqual(progress, [chunks[0], chunks[0] + chunks[1], chunks.join('')])
})

test('preserves complete history across 220 tool rounds and beyond the former context caps', async () => {
  let requests = 0
  const executed: string[] = []
  const result = await runAgentTask({
    prompt: 'Generate a large file.',
    signal: new AbortController().signal,
    request: async (turns) => {
      assert.deepEqual(turns[0], { role: 'user', content: 'Generate a large file.' })
      assert.equal(turns.length, 1 + requests * 2)
      if (requests >= 70) assert.ok(JSON.stringify(turns).length > 120_000)
      const ids = new Set<string>()
      for (const turn of turns) {
        if (turn.role === 'assistant') turn.tool_calls?.forEach((tool) => ids.add(tool.id))
        if (turn.role === 'tool') assert.ok(ids.has(turn.tool_call_id))
      }
      assert.equal(turns.filter((turn) => turn.role === 'tool').length, requests)
      return requests < 220
        ? { content: '', toolCalls: [call(String(requests++))], finishReason: 'tool_calls' }
        : done
    },
    runTool: async (tool) => {
      executed.push(tool.id)
      return JSON.stringify({ written: true, detail: 'x'.repeat(2_000) })
    },
    onWorking: () => {},
    onContent: () => {},
  })
  assert.equal(result, 'Done.')
  assert.equal(executed.length, 220)
  assert.equal(new Set(executed).size, 220)
})

test('never executes truncated tool calls and asks for smaller chunks', async () => {
  let requests = 0
  const executed: string[] = []
  await runAgentTask({
    prompt: 'Write a file.',
    signal: new AbortController().signal,
    request: async (turns) => {
      requests += 1
      if (requests === 1) return { content: 'Partial', toolCalls: [call('bad')], finishReason: 'length' }
      if (requests === 2) {
        assert.match(turns.at(-1)?.content ?? '', /No tools from that response ran/)
        assert.ok(!JSON.stringify(turns).includes('"bad"'))
        return { content: '', toolCalls: [call('0')], finishReason: 'tool_calls' }
      }
      return done
    },
    runTool: async (tool) => { executed.push(tool.id); return '{"written":true}' },
    onWorking: () => {},
    onContent: () => {},
  })
  assert.deepEqual(executed, ['0'])
})

test('fails explicitly after repeated unusable truncation, including reasoning-only responses', async () => {
  let requests = 0
  await assert.rejects(runAgentTask({
    prompt: 'Write a file.',
    signal: new AbortController().signal,
    request: async () => { requests += 1; return { content: '', toolCalls: [], finishReason: 'length' } },
    runTool: async () => { throw new Error('Must not execute') },
    onWorking: () => {},
    onContent: () => {},
  }), /repeatedly truncated/)
  assert.equal(requests, 4)
})

test('cancels between tools and does not start the next generation', async () => {
  const aborter = new AbortController()
  const executed: string[] = []
  let requests = 0
  await assert.rejects(runAgentTask({
    prompt: 'Write a file.',
    signal: aborter.signal,
    request: async () => {
      requests += 1
      return { content: '', toolCalls: [call('0'), call('1')], finishReason: 'tool_calls' }
    },
    runTool: async (tool) => { executed.push(tool.id); aborter.abort(); return '{"written":true}' },
    onWorking: () => {},
    onContent: () => {},
  }), { name: 'AbortError' })
  assert.deepEqual(executed, ['0'])
  assert.equal(requests, 1)
})

test('cancels after generation before executing any tool', async () => {
  const aborter = new AbortController()
  await assert.rejects(runAgentTask({
    prompt: 'Write a file.',
    signal: aborter.signal,
    request: async () => {
      aborter.abort()
      return { content: '', toolCalls: [call('0')], finishReason: 'tool_calls' }
    },
    runTool: async () => { assert.fail('Canceled tools must not execute') },
    onWorking: () => {},
    onContent: () => {},
  }), { name: 'AbortError' })
})

test('retains partial text on provider failure and detects repeated continuation', async () => {
  for (const repeats of [false, true]) {
    const progress: string[] = []
    let requests = 0
    await assert.rejects(runAgentTask({
      prompt: 'Continue.',
      signal: new AbortController().signal,
      request: async () => {
        if (requests++ > 0 && !repeats) throw new Error('Provider unavailable')
        return { content: 'Partial answer', toolCalls: [], finishReason: 'length' }
      },
      runTool: async () => '',
      onWorking: () => {},
      onContent: (content) => progress.push(content),
    }), repeats ? /without making progress/ : /Provider unavailable/)
    assert.deepEqual(progress, ['Partial answer'])
  }
})

test('ordinary chat remains a single request', async () => {
  const seen: AgentTurn[][] = []
  assert.equal(await runAgentTask({
    prompt: 'Hello.',
    signal: new AbortController().signal,
    request: async (turns) => { seen.push(turns); return done },
    runTool: async () => '',
    onWorking: () => {},
    onContent: () => {},
  }), 'Done.')
  assert.deepEqual(seen, [[{ role: 'user', content: 'Hello.' }]])
})

test('prepends the existing conversation once and preserves its snapshot through continuations and tools', async () => {
  const history: AgentTurn[] = [
    { role: 'user', content: 'I am learning to draw; remember my progress.' },
    { role: 'assistant', content: 'We can reflect on what improved next time.' },
  ]
  const expectedHistory = history.slice()
  const prompt = 'I practiced again today. Help me review it.'
  const seen: AgentTurn[][] = []
  const firstPart = '[[affinity:+1]]Your practice shows '
  const lastPart = 'real progress.'
  const result = await runAgentTask({
    prompt,
    history,
    signal: new AbortController().signal,
    request: async (turns) => {
      seen.push(turns)
      assert.deepEqual(turns.slice(0, expectedHistory.length), expectedHistory)
      assert.deepEqual(turns[expectedHistory.length], { role: 'user', content: prompt })
      assert.equal(turns.filter((turn) => turn.role === 'user' && turn.content === prompt).length, 1)
      if (seen.length === 1) {
        // Mutating a caller's list after starting the task must not alter this turn's context.
        history.push({ role: 'user', content: 'A later unrelated conversation.' })
        return { content: firstPart, toolCalls: [], finishReason: 'length' }
      }
      assert.equal(turns.some((turn) => turn.content === 'A later unrelated conversation.'), false)
      assert.ok(turns.some((turn) => turn.role === 'assistant' && turn.content === firstPart))
      if (seen.length === 2) return { content: '', toolCalls: [call('0')], finishReason: 'tool_calls' }
      assert.equal(turns.at(-1)?.role, 'tool')
      return { content: lastPart, toolCalls: [], finishReason: 'stop' }
    },
    runTool: async () => '{"written":true}',
    onWorking: () => {},
    onContent: () => {},
  })
  assert.equal(result, firstPart + lastPart)
  assert.equal(seen.length, 3)
  assert.deepEqual(seen[0], [...expectedHistory, { role: 'user', content: prompt }])
  assert.deepEqual(history.slice(0, expectedHistory.length), expectedHistory)
})
