import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { parseClaudeSessionFile } from './session-scanner-primary-parsers'

function line(model: string, text: string): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp: '2026-11-20T00:00:00.000Z',
    message: { role: 'assistant', model, content: [{ type: 'text', text }] }
  })
}

const prompt = JSON.stringify({
  type: 'user',
  timestamp: '2026-11-20T00:00:00.000Z',
  message: { role: 'user', content: 'hi' }
})

// Claude Code writes `<synthetic>` on its own notices (limits, interrupts); it names no model.
it.each([
  {
    lines: [prompt, line('claude-opus-4-5', 'a'), line('<synthetic>', 'b')],
    model: 'claude-opus-4-5'
  },
  { lines: [prompt, line('<synthetic>', 'b')], model: null }
])('ignores <synthetic> as the session model (%#)', async ({ lines, model }) => {
  const dir = mkdtempSync(join(tmpdir(), 'claude-model-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 's1.jsonl')
  writeFileSync(path, lines.join('\n'))
  const session = await parseClaudeSessionFile(
    { path, mtimeMs: 1, modifiedAt: '2026-11-20T00:00:00.000Z' },
    'linux'
  )
  expect(session?.model).toBe(model)
})
