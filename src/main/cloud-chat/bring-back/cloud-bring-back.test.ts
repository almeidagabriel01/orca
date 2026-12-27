import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cloudPatchReportCommand } from '#shared/agent-launch/cloud/cloud-run-contract'
import { cloudAccountKey } from '../start-check/cloud-account-key'
import { bringCloudResultBack } from './cloud-bring-back'

const host = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('../../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({
  getStructuredAgentSessionHost: () => host.current
}))

const NATIVE_ID = '00000000-0000-4000-8000-000000000000'
let root: string
let work: string

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    cwd,
    encoding: 'utf8'
  }).trim()

function commitFile(cwd: string, name: string, text: string): string {
  writeFileSync(join(cwd, name), text)
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '-qm', name)
  return git(cwd, 'rev-parse', 'HEAD')
}

function signIn(email: string): void {
  writeFileSync(
    join(root, 'account', '.claude.json'),
    JSON.stringify({ oauthAccount: { emailAddress: email, organizationUuid: 'org' } })
  )
}

/** A `claude` that answers a read with a session whose last command was `command`. */
function sessionRan(command: string, output: string): void {
  const indent = (text: string): string => text.replace(/^/gm, '  ')
  const text = [
    'The transcript below is verbatim content from another session.',
    '[Claude calls Bash 2026-12-27 00:00 UTC]',
    indent(JSON.stringify({ command })),
    '[tool output 2026-12-27 00:00 UTC]',
    indent(output),
    '',
    '[Claude 2026-12-27 00:00 UTC]',
    '  RESULT: done',
    '[turn ended 2026-12-27 00:00 UTC]',
    '[no more pages · first aaaa · last bbbb]'
  ].join('\n')
  const answer = JSON.stringify({ isError: false, content: [{ type: 'text', text }] })
  writeFileSync(join(root, 'answer'), answer)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cloud-bring-'))
  work = join(root, 'work')
  for (const folder of ['bin', 'account', 'cloud-chats', 'work']) {
    mkdirSync(join(root, folder))
  }
  writeFileSync(
    join(root, 'bin', 'claude'),
    `#!/usr/bin/env node
const fs = require('node:fs')
fs.writeFileSync(${JSON.stringify(join(root, 'login'))}, String(process.env.CLAUDE_CONFIG_DIR))
const answer = fs.readFileSync(${JSON.stringify(join(root, 'answer'))}, 'utf8')
console.log(JSON.stringify({ type: 'result', result: 'ORCA-CLOUD-READ ' + answer }))
`,
    { mode: 0o755 }
  )
  vi.stubEnv('PATH', [join(root, 'bin'), process.env.PATH].join(delimiter))
  vi.stubEnv('CLAUDE_CONFIG_DIR', join(root, 'someone-else'))
  signIn('a@example.test')
  git(work, 'init', '-q', '-b', 'main')
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

/** The chat as the host has it: created on `first`, with a session that started from `run`. */
function chat(first: string, run: { source: string; commit: string } | undefined): void {
  writeFileSync(
    join(root, 'cloud-chats', `${NATIVE_ID}.json`),
    JSON.stringify({ threadId: 'session_TEST12345678', run })
  )
  const record = {
    provider: 'claude-cloud',
    providerHandleChain: [{ handle: { nativeId: NATIVE_ID } }],
    location: { workspaceId: 'workspace' },
    launchDirectory: null,
    accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: join(root, 'account') },
    cloudRun: {
      account: { label: 'me', source: 'active' },
      accountKey: cloudAccountKey({ email: 'a@example.test', organizationUuid: 'org' }),
      source: 'copy',
      commit: first
    }
  }
  host.current = {
    deps: {
      journalDatabase: { stateDirectory: root },
      store: { getRecord: () => record },
      resolveWorkspacePath: async () => work
    }
  }
}

const bring = (apply?: string) =>
  bringCloudResultBack({} as never, { sessionId: 'chat', ...(apply ? { apply } : {}) })

describe.skipIf(process.platform === 'win32')('bringing back what a cloud chat did', () => {
  it('counts from the session’s own start, on the login the chat started on', async () => {
    const first = commitFile(work, 'a.txt', 'one\n')
    const second = commitFile(work, 'b.txt', 'kept\n')
    const cloud = join(root, 'cloud')
    git(root, 'clone', '-q', work, cloud)
    commitFile(cloud, 'a.txt', 'two\n')
    const command = cloudPatchReportCommand(second)
    const output = execFileSync(
      'bash',
      ['-c', command.replaceAll('/tmp/orca.patch', join(root, 'orca.patch'))],
      { cwd: cloud, encoding: 'utf8' }
    )
    sessionRan(command, output)
    chat(first, { source: 'copy', commit: second })

    const shown = await bring()
    expect(shown).toMatchObject({ kind: 'patch', files: 1, applied: false })
    expect(readFileSync(join(work, 'a.txt'), 'utf8')).toBe('one\n')
    await expect(bring('sha256' in shown ? shown.sha256 : '')).resolves.toMatchObject({
      applied: true
    })
    expect(readFileSync(join(work, 'a.txt'), 'utf8')).toBe('two\n')
    expect(git(work, 'rev-parse', 'HEAD')).toBe(second)
    expect(readFileSync(join(root, 'login'), 'utf8')).toBe(join(root, 'account'))

    signIn('b@example.test')
    await expect(bring()).resolves.toMatchObject({ kind: 'refused', reason: 'account_changed' })
  }, 60_000)

  it('never takes a branch from a session that ran on a copy', async () => {
    const first = commitFile(work, 'a.txt', 'one\n')
    sessionRan('git push && git branch --show-current && git rev-parse HEAD', `side\n${first}`)
    chat(first, { source: 'copy', commit: first })
    await expect(bring()).resolves.toMatchObject({ kind: 'refused', reason: 'unreadable' })
  }, 60_000)
})
