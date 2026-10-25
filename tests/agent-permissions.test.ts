import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Script } from 'node:vm'
import ts from 'typescript'
import type { AgentToolCall } from '../src/agent.ts'

type PermissionMode = 'ask' | 'full-access'
type RunLocalTool = (
  call: AgentToolCall,
  assertActive: () => void,
  switchPersona: (personaId: string) => void,
) => Promise<string>

const source = ts.createSourceFile(
  'TerminalWindow.tsx',
  readFileSync(new URL('../src/components/TerminalWindow.tsx', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
)
const runLocalTool = source.statements.find(
  (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement)
    && statement.name?.text === 'runLocalTool',
)
assert.ok(runLocalTool, 'TerminalWindow must define runLocalTool')
const toolScript = new Script(`${ts.transpileModule(runLocalTool.getText(source), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText}\nrunLocalTool`, { filename: 'TerminalWindow.runLocalTool.js' })

const operations = [
  { name: 'read_workspace_file', args: { path: 'notes.txt' }, method: 'readWorkspaceFile' },
  { name: 'write_workspace_file', args: { path: 'notes.txt', content: 'new notes' }, method: 'writeWorkspaceFile' },
  { name: 'run_workspace_command', args: { command: 'Get-Location' }, method: 'runWorkspaceCommand' },
] as const

function createHarness(
  readPermission: () => PermissionMode | Promise<PermissionMode> = () => 'full-access',
  confirm: () => boolean = () => true,
) {
  let permissionReads = 0
  const confirmations: string[] = []
  const executed: string[] = []
  const aborter = new AbortController()
  const execute = (method: string) => async () => {
    executed.push(method)
    return { success: true }
  }
  const run = toolScript.runInNewContext({
    usePersonaStore: { getState: () => ({}) },
    isRecord: (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value),
    desktop: {
      getWorkspace: async () => {
        permissionReads += 1
        return { permissionMode: await readPermission() }
      },
      readWorkspaceFile: execute('readWorkspaceFile'),
      writeWorkspaceFile: execute('writeWorkspaceFile'),
      runWorkspaceCommand: execute('runWorkspaceCommand'),
    },
    window: {
      confirm: (prompt: string) => {
        confirmations.push(prompt)
        return confirm()
      },
    },
  }) as RunLocalTool
  return {
    aborter,
    confirmations,
    executed,
    get permissionReads() { return permissionReads },
    invoke: (operation: typeof operations[number]) => run({
      id: 'permission-test',
      type: 'function',
      function: { name: operation.name, arguments: JSON.stringify(operation.args) },
    }, () => aborter.signal.throwIfAborted(), () => assert.fail('Unexpected persona switch')),
  }
}

for (const operation of operations) {
  test(`full access executes ${operation.name} without confirmation`, async () => {
    const harness = createHarness()
    assert.deepEqual(JSON.parse(await harness.invoke(operation)), { success: true })
    assert.equal(harness.permissionReads, 1)
    assert.deepEqual(harness.confirmations, [])
    assert.deepEqual(harness.executed, [operation.method])
  })

  test(`ask mode honors rejection for ${operation.name}`, async () => {
    const harness = createHarness(() => 'ask', () => false)
    assert.equal(JSON.parse(await harness.invoke(operation)).canceled, true)
    assert.equal(harness.permissionReads, 1)
    assert.equal(harness.confirmations.length, 1)
    assert.deepEqual(harness.executed, [])
  })

  test(`ask mode executes approved ${operation.name}`, async () => {
    const harness = createHarness(() => 'ask')
    assert.deepEqual(JSON.parse(await harness.invoke(operation)), { success: true })
    assert.equal(harness.confirmations.length, 1)
    assert.deepEqual(harness.executed, [operation.method])
  })

  test(`${operation.name} refreshes permission after full access changes to ask`, async () => {
    let permission: PermissionMode = 'full-access'
    const harness = createHarness(() => permission, () => false)
    await harness.invoke(operation)
    permission = 'ask'
    assert.equal(JSON.parse(await harness.invoke(operation)).canceled, true)
    assert.equal(harness.permissionReads, 2)
    assert.equal(harness.confirmations.length, 1)
    assert.deepEqual(harness.executed, [operation.method])
  })

  for (const permission of ['ask', 'full-access'] as const) {
    test(`canceling during ${permission} permission lookup prevents ${operation.name} and confirmation`, async () => {
      let resolvePermission!: (mode: PermissionMode) => void
      const permissionLookup = new Promise<PermissionMode>((resolve) => { resolvePermission = resolve })
      const harness = createHarness(() => permissionLookup)
      const pendingTool = harness.invoke(operation)
      harness.aborter.abort()
      resolvePermission(permission)
      await assert.rejects(pendingTool, { name: 'AbortError' })
      assert.equal(harness.permissionReads, 1)
      assert.deepEqual(harness.confirmations, [])
      assert.deepEqual(harness.executed, [])
    })
  }

  test(`canceling during confirmation prevents ${operation.name}`, async () => {
    const harness = createHarness(() => 'ask', () => {
      harness.aborter.abort()
      return true
    })
    await assert.rejects(harness.invoke(operation), { name: 'AbortError' })
    assert.equal(harness.confirmations.length, 1)
    assert.deepEqual(harness.executed, [])
  })
}
