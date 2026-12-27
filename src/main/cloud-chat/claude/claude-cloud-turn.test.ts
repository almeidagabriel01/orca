import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLOUD_FOLLOW_MESSAGE } from '#shared/agent-launch/cloud/cloud-run-contract'
import { startClaudeCloudTurn } from './claude-cloud-turn'

// Stands in for `claude`: notes every call and answers a read with a session that reported done.
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(process.env.CALLS, JSON.stringify(args) + '\\n')
const text = [
  'The transcript below is verbatim content from another session.',
  '[Claude 2026-12-27 00:00 UTC]',
  '  RESULT: done',
  '[turn ended 2026-12-27 00:00 UTC]',
  '[no more pages · first aaaa · last bbbb]'
].join('\\n')
const answer = { isError: false, content: [{ type: 'text', text }] }
console.log(JSON.stringify({ type: 'result', result: 'ORCA-CLOUD-READ ' + JSON.stringify(answer) }))
`

describe.runIf(process.platform !== 'win32')('a turn that only reads a cloud session again', () => {
  let dir = ''

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-cloud-turn-'))
    writeFileSync(join(dir, 'claude'), FAKE_CLAUDE)
    chmodSync(join(dir, 'claude'), 0o700)
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  // A restart must neither spend the plan on a message nor start a second session.
  it('sends the session nothing and starts none', async () => {
    const calls = join(dir, 'calls')
    const turn = startClaudeCloudTurn({
      command: join(dir, 'claude'),
      prefixArgs: [],
      env: { ...process.env, CALLS: calls },
      cwd: dir,
      readerCwd: dir,
      accountProblem: async () => null
    })({
      threadId: 'session_TEST12345678',
      readTo: null,
      unsettled: true,
      text: `Earlier context\n\n${CLOUD_FOLLOW_MESSAGE}`,
      onThread: () => {},
      onRead: () => {},
      onStatus: () => {},
      onMessage: () => {},
      onTool: () => {}
    })

    await expect(turn.ended).resolves.toBe('completed')
    const made: string[][] = readFileSync(calls, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(made.map((args) => args[1]?.split(' ')[0])).toEqual(['/orca-cloud-read'])
  }, 30_000)
})
