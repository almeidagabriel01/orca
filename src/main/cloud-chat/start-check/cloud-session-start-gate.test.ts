import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOUD_NEW_SESSION_PREFIX } from '#shared/agent-launch/cloud/cloud-read-actions'
import type { AgentJournalTypedBy } from '#shared/agent-session/journal/agent-journal-typed-by'
import { combinedQueueBody } from '../../native-chat/agent-session-journal/queued-messages/journal-domain-queue-batch-body'
import {
  cloudCopyNeededPath,
  cloudStartSourcePath,
  takeCloudStartSource
} from '../bridge/cloud-chat-start-source'
import { cloudAccountKey } from './cloud-account-key'
import { withInputOffer } from '../../native-chat/agent-session-wire/delivery/structured-agent-session-input-admission'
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
      account: { label: 'jane.doe', source: 'project' },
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
  const send = async (
    consent: 'allowed' | 'denied',
    text: string,
    typedBy?: AgentJournalTypedBy
  ) => {
    const runtime = {
      showRepo: async () => ({
        id: 'repo',
        path: join(root, 'project'),
        kind: 'git',
        cloudCopyConsent: {
          [cloudAccountKey({ email: 'a@example.test', organizationUuid: 'org' })!]: consent
        }
      }),
      parts: {
        catalog: {
          showManagedWorktree: async () => ({
            id: 'workspace',
            repoId: 'repo',
            path: join(root, 'repo')
          })
        }
      }
    } as unknown as Parameters<typeof cloudSessionStartRefusal>[0]
    const adapter = withCloudStartGate(
      { dispatch: withInputOffer(dispatched) },
      (sessionId, message) => cloudSessionStartRefusal(runtime, sessionId, message)
    )
    dispatched.mockClear()
    return adapter.dispatch({
      sessionId: 'chat',
      body: { blocks: [{ type: 'text', text }], typedBy }
    } as unknown as Parameters<typeof adapter.dispatch>[0])
  }

  /** What the bridge finds when it goes to start the session. */
  const ticket = () => takeCloudStartSource(cloudStartSourcePath(join(root, 'cloud-chats'), 'chat'))

  it('starts no new session once the copy is not allowed', async () => {
    const result = await send('denied', `${CLOUD_NEW_SESSION_PREFIX}fix it`)
    expect(result).toMatchObject({ state: 'rejected' })
    // Guests read this chat, and the label is a part of the email.
    expect(JSON.stringify(result)).toContain('(one with no name)')
    expect(JSON.stringify(result)).not.toContain('jane.doe')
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
      copyNeededPath: cloudCopyNeededPath(
        join(root, 'cloud-chats'),
        cloudAccountKey({ email: 'a@example.test', organizationUuid: 'org' })!,
        join(root, 'project')
      ),
      accountName: 'one with no name'
    })
    expect(ticket()).toBeNull()
  })

  it('starts no session for a teammate, who may still answer the running one', async () => {
    const guest = { by: 'device', deviceId: 'theirs', own: true, guest: true } as const
    const fresh = `${CLOUD_NEW_SESSION_PREFIX}fix it`
    expect(JSON.stringify(await send('allowed', fresh, guest))).toContain('Only the owner')
    expect(dispatched).not.toHaveBeenCalled()
    expect(ticket()).toBeNull()
    // The bridge finds the request inside a message too.
    await send('allowed', `Please.\n\n${fresh}`, guest)
    expect(dispatched).not.toHaveBeenCalled()
    await send('allowed', 'the first one', guest)
    expect(dispatched).toHaveBeenCalledTimes(1)
    // Their chat's first message, once nothing runs there yet.
    rmSync(join(root, 'cloud-chats', `${NATIVE_ID}.json`))
    await send('allowed', 'fix it', guest)
    expect(dispatched).not.toHaveBeenCalled()
    // Sent together with the owner's own queued message, theirs still starts nothing.
    const queued = (typedBy: AgentJournalTypedBy) => ({
      body: {
        kind: 'message' as const,
        role: 'user' as const,
        blocks: [{ type: 'text' as const, text: 'x' }],
        typedBy
      }
    })
    const both = combinedQueueBody([queued({ by: 'device', deviceId: 'phone' }), queued(guest)])
    await send('allowed', 'fix it', both.typedBy)
    expect(dispatched).not.toHaveBeenCalled()
    // The owner's phone, signed in to another account of theirs, is no teammate.
    await send('allowed', 'fix it', { by: 'device', deviceId: 'phone', own: false })
    expect(dispatched).toHaveBeenCalledTimes(1)
  })
})
