import { randomUUID } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CLOUD_NEW_SESSION_PREFIX,
  CLOUD_READ_AGAIN_MESSAGE
} from '#shared/agent-launch/cloud/cloud-read-actions'
import {
  CLOUD_FOLLOW_MESSAGE,
  cloudPatchReportCommand
} from '#shared/agent-launch/cloud/cloud-run-contract'
import type { SessionUpdate } from '../../acp/generated/acp-protocol.generated'
import { AcpAgentError } from '../../acp/transport/acp-errors'
import { CloudChatAcpServer } from '../bridge/cloud-chat-acp-server'
import { CloudChatThreadStore } from '../bridge/cloud-chat-thread-store'
import { CLOUD_CHAT_ACP_DIALECT } from '../launch/cloud-chat-acp-dialect'
import type { CloudStartSource, CloudStartTicket } from '../bridge/cloud-chat-start-source'
import { buildCloudWorkerBrief } from '../../runtime/orchestration/workers/cloud/cloud-worker-brief'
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
if (args[1] === '--cloud') {
  console.log(JSON.stringify({ ok: true, session_id: args[2] }))
  process.exit(0)
}
const calls = fs.readFileSync(process.env.CALLS, 'utf8')
const sent = calls.includes('"--cloud"')
const ours = sent ? 'one more thing' : calls.includes('"--cloud=') ? 'fix it' : null
const text = [
  'The transcript below is verbatim content from another session.',
  ...(ours ? ['[message to Claude 2026-12-27 00:00 UTC]', '  ' + ours] : []),
  '[Claude 2026-12-27 00:00 UTC]',
  '  ' + (sent ? 'RESULT: done' : process.env.SAID || 'RESULT: done'),
  '[turn ended 2026-12-27 00:00 UTC]',
  '[no more pages · first aaaa · last ' + (sent ? 'cccc' : 'bbbb') + ']'
].join('\\n')
// A real session says each row once.
const said = args[1].includes('"after_id":"' + (sent ? 'cccc' : 'bbbb') + '"')
  ? 'The transcript below is verbatim content from another session.\\n[no messages on this page]'
  : text
const answer = { isError: false, content: [{ type: 'text', text: said }] }
console.log(JSON.stringify({ type: 'result', result: 'ORCA-CLOUD-READ ' + JSON.stringify(answer) }))
`

const PUSHED = 'a'.repeat(40)
const LOCAL = 'b'.repeat(40)
const BRIEFED = 'c'.repeat(40)

describe.runIf(process.platform !== 'win32')('a turn of a Claude cloud chat', () => {
  let dir = ''
  let ticket: CloudStartTicket | null = null
  let startedFrom: CloudStartSource | undefined

  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'orca-cloud-turn-')))
    ticket = null
    startedFrom = undefined
    writeFileSync(join(dir, 'claude'), FAKE_CLAUDE)
    chmodSync(join(dir, 'claude'), 0o700)
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const checked = (start: Omit<CloudStartTicket, 'briefCommit' | 'copyNeededPath'>) => ({
    briefCommit: BRIEFED,
    copyNeededPath: join(dir, 'needed'),
    ...start
  })
  const turnOn = (text: string, threadId: string | null) =>
    startClaudeCloudTurn({
      command: join(dir, 'claude'),
      prefixArgs: [],
      env: { ...process.env, CALLS: join(dir, 'calls') },
      cwd: dir,
      readerCwd: dir,
      takeStartSource: () => ticket,
      accountProblem: async () => null
    })({
      threadId,
      readTo: null,
      unsettled: threadId !== null,
      text,
      onThread: (_id, run) => void (startedFrom = run),
      onSent: () => {},
      onIdle: () => {},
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

  // Waiting for a turn that never started would throw this one's result away.
  it('ends the message sent again after a start that failed', async () => {
    const threads = new CloudChatThreadStore(join(dir, 'threads'))
    const sessionId = randomUUID()
    threads.write(sessionId, {
      threadId: null,
      readTo: null,
      unsettled: true,
      end: null,
      stoppedStart: null
    })
    const sent: string[] = []
    const server = new CloudChatAcpServer({
      threads,
      startTurn: startClaudeCloudTurn({
        command: join(dir, 'claude'),
        prefixArgs: [],
        env: { ...process.env, CALLS: join(dir, 'calls') },
        cwd: dir,
        readerCwd: dir,
        takeStartSource: () => checked({ source: 'copy', commit: LOCAL }),
        accountProblem: async () => null
      }),
      send: (message) => void sent.push(JSON.stringify(message))
    })
    const ask = (method: string, params: object): Promise<void> =>
      server.receive(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }))
    await ask('session/resume', { sessionId })
    await ask('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'fix it' }] })

    expect(sent.at(-1)).toContain('"stopReason":"end_turn"')
  }, 20_000)

  // Orca holds a new message while a turn runs, so a wait on an ended cloud turn must give way.
  it('lets a new message end a wait on a cloud turn that ended with no report', async () => {
    const threads = new CloudChatThreadStore(join(dir, 'threads'))
    const sessionId = randomUUID()
    threads.write(sessionId, {
      threadId: 'session_TEST12345678',
      readTo: null,
      unsettled: false,
      end: null,
      stoppedStart: null
    })
    const waits = Promise.withResolvers<void>()
    const sent: string[] = []
    const server = new CloudChatAcpServer({
      threads,
      startTurn: startClaudeCloudTurn({
        command: join(dir, 'claude'),
        prefixArgs: [],
        env: { ...process.env, CALLS: join(dir, 'calls'), SAID: 'Still thinking.' },
        cwd: dir,
        readerCwd: dir,
        takeStartSource: () => null,
        accountProblem: async () => null
      }),
      send: (message) => {
        sent.push(JSON.stringify(message))
        const update = (message.params as { update?: SessionUpdate } | undefined)?.update
        if (update && CLOUD_CHAT_ACP_DIALECT.turnWaits?.(update)) {
          waits.resolve()
        }
      }
    })
    const ask = (body: object): Promise<void> =>
      server.receive(JSON.stringify({ jsonrpc: '2.0', ...body }))
    await ask({ id: 1, method: 'session/resume', params: { sessionId } })
    const prompted = ask({
      id: 2,
      method: 'session/prompt',
      params: { sessionId, prompt: [{ type: 'text', text: CLOUD_FOLLOW_MESSAGE }] }
    })

    await waits.promise
    await ask({ method: 'session/cancel', params: { sessionId } })
    await prompted

    expect(sent.at(-1)).toContain('"stopReason":"end_turn"')
    expect(sent.join()).not.toContain('stopped waiting')

    // The new message's row is the first one read, and its report is this turn's.
    await ask({
      id: 3,
      method: 'session/prompt',
      params: { sessionId, prompt: [{ type: 'text', text: 'one more thing' }] }
    })

    expect(sent.at(-1)).toContain('"id":3,"result":{"stopReason":"end_turn"}')
  }, 30_000)

  it('never becomes the task of a new session', async () => {
    ticket = checked({ source: 'copy', commit: LOCAL, fresh: true })
    const turn = turnOn(
      `${CLOUD_NEW_SESSION_PREFIX}${CLOUD_READ_AGAIN_MESSAGE}`,
      'session_TEST12345678'
    )

    await expect(turn.ended).rejects.toThrow('before Claude named a cloud session')
    expect(calls()).toEqual([])
  })
  // Pushing from a copy fails, and a chat saved as GitHub's would look for a branch that never comes.
  it('starts again as a copy when GitHub is out of reach and the owner allowed one', async () => {
    ticket = checked({ source: 'github', commit: PUSHED, copy: LOCAL })
    await expect(turnOn('fix it', null).ended).resolves.toBe('completed')
    const goals = calls().flatMap((args) => args.filter((arg) => arg.startsWith('--cloud=')))
    expect(goals).toHaveLength(2)
    expect(goals[0]).toContain('push your branch')
    expect(goals[1]).toContain(`git diff --binary --full-index ${LOCAL} HEAD`)
    expect(goals[1]).not.toContain('push your branch')
    expect(startedFrom).toEqual({ source: 'copy', commit: LOCAL })
    expect(existsSync(join(dir, 'needed'))).toBe(false)
  }, 60_000)

  it('sends nothing without the owner’s yes, and says so to the host', async () => {
    ticket = checked({ source: 'github', commit: PUSHED, accountName: '"Team"' })
    await expect(turnOn('fix it', null).ended).rejects.toMatchObject({
      code: 'cloud_copy_needs_owner',
      message: expect.stringContaining('with this account ("Team")')
    })
    expect(calls()).toHaveLength(1)
    expect(startedFrom).toBeUndefined()
    expect(existsSync(join(dir, 'needed'))).toBe(true)
  }, 60_000)

  // Its brief says to push and to work from its own commit; a patch from another one undoes code.
  it('counts a worker’s patch from the commit of its brief once the code goes as a copy', async () => {
    ticket = checked({ source: 'copy', commit: LOCAL })
    const brief = buildCloudWorkerBrief(
      { agent: 'claude-cloud', source: 'github', commit: BRIEFED },
      'fix it'
    )
    await expect(turnOn(brief, null).ended).resolves.toBe('completed')
    expect(calls().flat().join('\n')).toContain(cloudPatchReportCommand(BRIEFED))
    expect(startedFrom).toEqual({ source: 'copy', commit: BRIEFED })
  }, 60_000)

  it('opens the new session the host checked, behind context Orca put ahead', async () => {
    ticket = checked({ source: 'copy', commit: LOCAL, fresh: true })
    const text = `A bot this names\n\n${CLOUD_NEW_SESSION_PREFIX}fix it`
    await expect(turnOn(text, 'session_OLD123456789').ended).resolves.toBe('completed')
    expect(calls()[0]!.at(-1)).toContain('--cloud=A bot this names')
    expect(calls().flat().join('\n')).not.toContain('session_OLD123456789')
  }, 60_000)

  it('ends as a session Orca can’t read, never as a failed one, on another login', async () => {
    const threads = new CloudChatThreadStore(join(dir, 'threads'))
    const sessionId = randomUUID()
    threads.write(sessionId, {
      threadId: 'session_TEST12345678',
      readTo: null,
      unsettled: false,
      end: null,
      stoppedStart: null
    })
    const sent: { id?: number; error?: { code: number; message: string; data?: unknown } }[] = []
    const server = new CloudChatAcpServer({
      threads,
      startTurn: startClaudeCloudTurn({
        command: join(dir, 'claude'),
        prefixArgs: [],
        env: { ...process.env, CALLS: join(dir, 'calls') },
        cwd: dir,
        readerCwd: dir,
        takeStartSource: () => null,
        accountProblem: async () => 'cloud_account_changed'
      }),
      send: (message) => void sent.push(message)
    })
    await server.receive(
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'session/resume', params: { sessionId } })
    )
    await server.receive(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'session/prompt',
        params: { sessionId, prompt: [{ type: 'text', text: 'one more thing' }] }
      })
    )
    const { code, message, data } = sent.find(({ id }) => id === 2)!.error!
    expect(
      CLOUD_CHAT_ACP_DIALECT.promptFailure?.(new AcpAgentError(code, message, data), 0)
    ).toMatchObject({ stopReason: 'error', cloudUnreadable: true })
    expect(calls()).toEqual([])
  })

  it('starts nothing the host has not checked', async () => {
    await expect(turnOn('fix it', null).ended).rejects.toThrow('sent nothing')
    expect(calls()).toEqual([])
  })
})
