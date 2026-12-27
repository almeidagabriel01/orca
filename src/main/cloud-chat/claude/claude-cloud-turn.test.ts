import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CLOUD_NEW_SESSION_PREFIX,
  CLOUD_READ_AGAIN_MESSAGE
} from '#shared/agent-launch/cloud/cloud-read-actions'
import { CLOUD_FOLLOW_MESSAGE } from '#shared/agent-launch/cloud/cloud-run-contract'
import type { CloudStartSource, CloudStartTicket } from '../bridge/cloud-chat-start-source'
import { startClaudeCloudTurn } from './claude-cloud-turn'

// Stands in for `claude`: notes every call and answers a read with a session that reported done.
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(process.env.CALLS, JSON.stringify(args) + '\\n')
if (args.some((arg) => arg.startsWith('--cloud='))) {
  // As measured: asked before anything is sent, with the cursor on "No".
  console.log('Upload this repository to Anthropic?\\n' + process.cwd() + "\\nThis cloud session isn't starting from GitHub, so Claude Code would upload your local repository instead, including unpushed commits and uncommitted changes to tracked files.\\n❯ No, don't start the session\\n  Yes, upload it and don't ask again for this repository\\nenter to confirm · esc to cancel")
  process.stdin.on('data', (keys) => {
    if (/[\\r\\n]/.test(String(keys))) {
      console.log('View: https://claude.ai/code/session_TEST12345678?from=cli')
      process.exit(0)
    }
  })
  return
}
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

describe.runIf(process.platform !== 'win32')('a turn of a Claude cloud chat', () => {
  let dir = ''
  let ticket: CloudStartTicket | null = null
  let noted = 0
  let startedFrom: CloudStartSource | undefined

  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'orca-cloud-turn-')))
    ticket = null
    noted = 0
    startedFrom = undefined
    writeFileSync(join(dir, 'claude'), FAKE_CLAUDE)
    chmodSync(join(dir, 'claude'), 0o700)
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const turnOn = (text: string, threadId: string | null) =>
    startClaudeCloudTurn({
      command: join(dir, 'claude'),
      prefixArgs: [],
      env: { ...process.env, CALLS: join(dir, 'calls') },
      cwd: dir,
      readerCwd: dir,
      takeStartSource: () => ticket,
      noteCopyNeeded: () => void (noted += 1),
      accountProblem: async () => null
    })({
      threadId,
      readTo: null,
      unsettled: true,
      text,
      onThread: (_id, run) => void (startedFrom = run),
      onSent: () => {},
      onRead: () => {},
      onStatus: () => {},
      onMessage: () => {},
      onTool: () => {}
    })
  const calls = (): string[][] =>
    existsSync(join(dir, 'calls'))
      ? readFileSync(join(dir, 'calls'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      : []

  // A restart must neither spend the plan on a message nor start a second session.
  it('sends the session nothing and starts none', async () => {
    const turn = turnOn(`Earlier context\n\n${CLOUD_FOLLOW_MESSAGE}`, 'session_TEST12345678')

    await expect(turn.ended).resolves.toBe('completed')
    expect(calls().map((args) => args[1]?.split(' ')[0])).toEqual(['/orca-cloud-read'])
  }, 30_000)

  it('never becomes the task of a new session', async () => {
    const turn = turnOn(
      `${CLOUD_NEW_SESSION_PREFIX}${CLOUD_READ_AGAIN_MESSAGE}`,
      'session_TEST12345678'
    )

    await expect(turn.ended).rejects.toThrow('before Claude named a cloud session')
    expect(calls()).toEqual([])
  })
  // Pushing from a copy fails, and a chat saved as GitHub's would look for a branch that never comes.
  it('starts again as a copy when GitHub is out of reach and the owner allowed one', async () => {
    ticket = { source: 'github', commit: 'pushed0', copy: 'local00' }
    await expect(turnOn('fix it', null).ended).resolves.toBe('completed')
    const goals = calls().flatMap((args) => args.filter((arg) => arg.startsWith('--cloud=')))
    expect(goals).toHaveLength(2)
    expect(goals[0]).toContain('push your branch')
    expect(goals[1]).toContain('git diff --binary --full-index local00 HEAD')
    expect(goals[1]).not.toContain('push your branch')
    expect(startedFrom).toEqual({ source: 'copy', commit: 'local00' })
    expect(noted).toBe(0)
  }, 60_000)

  it('sends nothing without the owner’s yes, and says so to the host', async () => {
    ticket = { source: 'github', commit: 'pushed0' }
    await expect(turnOn('fix it', null).ended).rejects.toMatchObject({
      code: 'cloud_copy_needs_owner'
    })
    expect(calls()).toHaveLength(1)
    expect(startedFrom).toBeUndefined()
    expect(noted).toBe(1)
  }, 60_000)

  it('starts nothing the host has not checked', async () => {
    await expect(turnOn('fix it', null).ended).rejects.toThrow('sent nothing')
    expect(calls()).toEqual([])
  })
})
