import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CLOUD_NEW_SESSION_PREFIX,
  CLOUD_READ_AGAIN_MESSAGE
} from '#shared/agent-launch/cloud/cloud-read-actions'
import { CLOUD_FOLLOW_MESSAGE } from '#shared/agent-launch/cloud/cloud-run-contract'
import type { SessionUpdate } from '../../acp/generated/acp-protocol.generated'
import { CloudChatAcpServer } from '../bridge/cloud-chat-acp-server'
import { CloudChatThreadStore } from '../bridge/cloud-chat-thread-store'
import { CLOUD_CHAT_ACP_DIALECT } from '../launch/cloud-chat-acp-dialect'
import { startClaudeCloudTurn } from './claude-cloud-turn'

// Stands in for `claude`: notes every call and answers a read with a session that reported done.
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(process.env.CALLS, JSON.stringify(args) + '\\n')
if (args[1] === '--cloud') {
  console.log(JSON.stringify({ ok: true, session_id: args[2] }))
  process.exit(0)
}
const sent = fs.readFileSync(process.env.CALLS, 'utf8').includes('"--cloud"')
const text = [
  'The transcript below is verbatim content from another session.',
  ...(sent ? ['[message to Claude 2026-12-27 00:00 UTC]', '  one more thing'] : []),
  '[Claude 2026-12-27 00:00 UTC]',
  '  ' + (sent ? 'RESULT: done' : process.env.SAID || 'RESULT: done'),
  '[turn ended 2026-12-27 00:00 UTC]',
  '[no more pages · first aaaa · last ' + (sent ? 'cccc' : 'bbbb') + ']'
].join('\\n')
// A real session says each row once.
const said = args[1].includes('"after_id":"cccc"')
  ? 'The transcript below is verbatim content from another session.\\n[no messages on this page]'
  : text
const answer = { isError: false, content: [{ type: 'text', text: said }] }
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

  const turnOn = (text: string, threadId: string | null) =>
    startClaudeCloudTurn({
      command: join(dir, 'claude'),
      prefixArgs: [],
      env: { ...process.env, CALLS: join(dir, 'calls') },
      cwd: dir,
      readerCwd: dir,
      accountProblem: async () => null
    })({
      threadId,
      readTo: null,
      unsettled: true,
      text,
      onThread: () => {},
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
    const turn = turnOn(
      `${CLOUD_NEW_SESSION_PREFIX}${CLOUD_READ_AGAIN_MESSAGE}`,
      'session_TEST12345678'
    )

    await expect(turn.ended).rejects.toThrow('before Claude named a cloud session')
    expect(calls()).toEqual([])
  })
})
