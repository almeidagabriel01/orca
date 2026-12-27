import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOUD_NEW_SESSION_PREFIX } from '#shared/agent-launch/cloud/cloud-read-actions'
import { cloudStartSourcePath, takeCloudStartSource } from '../bridge/cloud-chat-start-source'
import { cloudAccountKey } from './cloud-account-key'
import { cloudSessionStartRefusal, withCloudStartGate } from './cloud-session-start-gate'

const host = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('../../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({
  getStructuredAgentSessionHost: () => host.current
}))

const NATIVE_ID = '00000000-0000-4000-8000-000000000000'
let root: string

function signIn(email: string): void {
  mkdirSync(join(root, 'account'), { recursive: true })
  writeFileSync(
    join(root, 'account', '.claude.json'),
    JSON.stringify({ oauthAccount: { emailAddress: email, organizationUuid: 'org' } })
  )
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cloud-gate-'))
  // A repository with no `origin`, so a new session would send a copy.
  execFileSync('git', ['init', '-q', '-b', 'main', join(root, 'repo')])
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'x', '--allow-empty'],
    { cwd: join(root, 'repo') }
  )
  signIn('a@example.test')
  // The chat already has its cloud session.
  mkdirSync(join(root, 'cloud-chats'))
  writeFileSync(
    join(root, 'cloud-chats', `${NATIVE_ID}.json`),
    JSON.stringify({ threadId: 'session_01DxgbHRit6xKVgn4bwd4xfy' })
  )
  const key = cloudAccountKey({ email: 'a@example.test', organizationUuid: 'org' })!
  const record = {
    provider: 'claude-cloud',
    providerHandleChain: [{ handle: { nativeId: NATIVE_ID } }],
    location: { workspaceId: 'workspace' },
    accountChoice: 'system',
    accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: join(root, 'account') },
    cloudRun: {
      account: { label: 'me', source: 'active' },
      accountKey: key,
      source: 'copy',
      commit: 'abc'
    }
  }
  host.current = {
    deps: {
      journalDatabase: { stateDirectory: root },
      store: { getRecord: () => record, getConversation: () => record }
    }
  }
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('the cloud start gate on a chat already in the cloud', () => {
  const dispatched = vi.fn(async (_input: unknown) => ({ state: 'admitted' as const }))
  const send = async (consent: 'allowed' | 'denied', text: string) => {
    const runtime = {
      showRepo: async () => ({
        id: 'repo',
        path: join(root, 'repo'),
        kind: 'git',
        cloudCopyConsent: {
          [cloudAccountKey({ email: 'a@example.test', organizationUuid: 'org' })!]: consent
        }
      }),
      showManagedWorktree: async () => ({
        id: 'workspace',
        repoId: 'repo',
        path: join(root, 'repo')
      })
    } as unknown as Parameters<typeof cloudSessionStartRefusal>[0]
    const adapter = withCloudStartGate({ dispatch: dispatched }, (sessionId, message) =>
      cloudSessionStartRefusal(runtime, sessionId, message)
    )
    dispatched.mockClear()
    return adapter.dispatch({
      sessionId: 'chat',
      body: { blocks: [{ type: 'text', text }] }
    } as unknown as Parameters<typeof adapter.dispatch>[0])
  }

  /** What the bridge finds when it goes to start the session. */
  const ticket = () => takeCloudStartSource(cloudStartSourcePath(join(root, 'cloud-chats'), 'chat'))

  it('starts no new session once the copy is not allowed', async () => {
    const result = await send('denied', `${CLOUD_NEW_SESSION_PREFIX}fix it`)
    expect(result).toMatchObject({ state: 'rejected' })
    expect(dispatched).not.toHaveBeenCalled()
    expect(ticket()).toBeNull()
  })

  it('starts no new session on another login in the same folder', async () => {
    signIn('b@example.test')
    const result = await send('allowed', `${CLOUD_NEW_SESSION_PREFIX}fix it`)
    expect(result).toMatchObject({ state: 'rejected' })
    expect(dispatched).not.toHaveBeenCalled()
  })

  it('lets an answer to the running session through, and a new one with permission', async () => {
    await send('denied', 'the first one')
    expect(dispatched).toHaveBeenCalledTimes(1)
    expect(ticket()).toBeNull()
    await send('allowed', `${CLOUD_NEW_SESSION_PREFIX}fix it`)
    expect(dispatched).toHaveBeenCalledTimes(1)
    // The commit of now, not the `abc` its chat was created with, and good for one start.
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: join(root, 'repo') })
    expect(ticket()).toEqual({
      source: 'copy',
      commit: commit.toString().trim(),
      fresh: true,
      briefCommit: 'abc',
      copyNeededPath: expect.stringContaining(join(root, 'cloud-chats'))
    })
    expect(ticket()).toBeNull()
  })
})
