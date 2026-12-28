import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOUD_FOLLOW_MESSAGE } from '#shared/agent-launch/cloud/cloud-run-contract'
import type { CloudChatTurnInput, CloudSessionSeen } from '../bridge/cloud-chat-turn'
import { startClaudeCloudTurn } from './claude-cloud-turn'

const SESSION = 'session_TEST12345678'
const TASK = 'measure it'
const MINUTE = 60_000

// Stands in for `claude`: each read gets the page saved for the event it reads on from.
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
if (args.some((arg) => arg.startsWith('--cloud='))) {
  console.log('View: https://claude.ai/code/${SESSION}?from=cli')
  process.exit(0)
}
if (args[1] === '--cloud') {
  console.log(JSON.stringify({ ok: true, session_id: args[2] }))
  process.exit(0)
}
const { after_id } = JSON.parse(args[1].slice(args[1].indexOf('{')))
const pages = JSON.parse(fs.readFileSync(process.env.PAGES, 'utf8'))
const text = pages[after_id ?? 'start'] ||
  'The transcript below is verbatim content from another session.\\n[no messages on this page]'
console.log(JSON.stringify({ type: 'result', result: 'ORCA-CLOUD-READ ' + JSON.stringify({ content: [{ type: 'text', text }] }) }))
`

const AT = '2026-12-28 00:53 UTC'
const row = (label: string, ...text: string[]): string[] => [
  `[${label} ${AT}]`,
  ...text.map((line) => `  ${line}`),
  ''
]
const page = (last: string, ...rows: string[][]): string =>
  [
    'The transcript below is verbatim content from another session.',
    ...(rows.length > 0 ? rows.flat() : ['[no messages on this page]', '']),
    `[no more pages · first aaaa · last ${last}]`
  ].join('\n')

const inBackground = (id: string): string[][] => [
  row('Claude calls Bash', '{"command":"bash /tmp/run.sh","run_in_background":true}'),
  row(
    'tool output',
    `Command running in background with ID: ${id}. Output is being written to: /tmp/${id}.output. You will be notified when it completes.`
  )
]
const ENDED = row('turn ended')

describe.runIf(process.platform !== 'win32')('a cloud session that works in the background', () => {
  let dir = ''
  let skipped = 0
  const now = Date.now

  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'orca-cloud-background-')))
    skipped = 0
    writeFileSync(join(dir, 'claude'), FAKE_CLAUDE)
    chmodSync(join(dir, 'claude'), 0o700)
    vi.spyOn(Date, 'now').mockImplementation(() => now() + skipped)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(dir, { recursive: true, force: true })
  })

  /** Runs a turn over `pages`; `later` skips time once a page was read to its end. */
  const run = async (
    pages: Record<string, string>,
    later: Record<string, number>,
    from: Pick<CloudChatTurnInput, 'threadId' | 'readTo' | 'seen' | 'unsettled' | 'text'> = {
      threadId: null,
      readTo: null,
      unsettled: false,
      text: TASK
    }
  ) => {
    writeFileSync(join(dir, 'pages'), JSON.stringify(pages))
    const said: string[] = []
    const seen: Record<string, CloudSessionSeen | undefined> = {}
    const states: (string | undefined)[] = []
    const end = await startClaudeCloudTurn({
      command: join(dir, 'claude'),
      prefixArgs: [],
      env: { ...process.env, PAGES: join(dir, 'pages') },
      cwd: dir,
      readerCwd: dir,
      takeStartSource: () => ({
        source: 'github',
        commit: 'a'.repeat(40),
        briefCommit: 'a'.repeat(40),
        copyNeededPath: join(dir, 'needed')
      }),
      accountProblem: async () => null
    })({
      ...from,
      onThread: () => {},
      onSent: () => {},
      onIdle: () => {},
      onRead: (readTo, stood) => {
        // The last word on a page is saved again as the turn ends.
        if (!(readTo in seen)) {
          skipped += later[readTo] ?? 0
        }
        seen[readTo] = stood
      },
      onStatus: ({ readState }) => void states.push(readState),
      onMessage: ({ text }) => void said.push(text),
      onTool: () => {}
    }).ended
    return { end, said, seen, states }
  }

  // As a real session was read: only events the reader hides at first, then Claude's work without the
  // message it answers, which was filed before them.
  it('takes the report a background script woke the session for', async () => {
    const { end, said, seen, states } = await run(
      {
        start: page('setup'),
        setup: page('waits', ...inBackground('b1'), row('Claude', 'I wait for it.'), ENDED),
        waits: page(
          'done',
          row('Claude calls Bash', '{"command":"cat /tmp/run.log"}'),
          row('tool output', 'pass 7698'),
          row('Claude', 'RESULT: done', 'pass 7698'),
          ENDED
        )
      },
      { waits: 45 * MINUTE }
    )

    expect(end).toBe('completed')
    expect(said).toEqual(['I wait for it.', 'RESULT: done\npass 7698'])
    expect(seen.waits).toEqual({ over: 'ended', result: null, background: 1 })
    expect(seen.done).toEqual({ over: 'ended', result: 'done' })
    expect(states).not.toContain('waiting')
  }, 60_000)

  it('waits for the second of two tasks after a restart, though the first named no result', async () => {
    const { end, said, seen } = await run(
      {
        both: page('first', row('Claude', 'One is done.'), ENDED),
        first: page('second', row('Claude', 'RESULT: failed', 'exit 1'), ENDED)
      },
      { first: 45 * MINUTE },
      {
        threadId: SESSION,
        readTo: 'both',
        seen: { over: 'ended', result: null, background: 2 },
        unsettled: true,
        text: CLOUD_FOLLOW_MESSAGE
      }
    )

    expect(end).toBe('completed')
    expect(said.at(-1)).toBe('RESULT: failed\nexit 1')
    expect(seen.first).toMatchObject({ over: 'ended', background: 1 })
  }, 90_000)

  it('stops waiting soon once no task is left and none named a result', async () => {
    const { end, said } = await run(
      {
        start: page('waits', ...inBackground('b1'), ENDED),
        waits: page('woke', row('Claude', 'It ended.'), ENDED)
      },
      { woke: 11 * MINUTE }
    )

    expect(end).toBe('completed')
    expect(said).toEqual(['It ended.'])
  }, 60_000)
})
