import { beforeEach, expect, it, vi } from 'vitest'
import type { CloudWorker } from '../../../../../../orchestration/workers/cloud/cloud-worker'
import type { OrcaRuntimeService } from '../../../../../../orca-runtime'
import { prepareCloudWorker, requireCloudWorkerLogin } from './cloud-worker-source'

const login = vi.hoisted(() => ({
  active: 'account-b',
  keys: {} as Record<string, string>,
  named: {}
}))
vi.mock('../../../../../../../cloud-chat/start-check/cloud-start-check', () => ({
  checkCloudStart: async (_runtime: unknown, request: { account?: string }) => {
    const accountChoice = request.account ?? login.active
    const accountKey = login.keys[accountChoice]
    return accountKey
      ? {
          ok: true,
          start: {
            accountChoice,
            run: {
              account: { label: 'someone', source: 'active' },
              accountKey,
              source: 'github',
              commit: 'c1'
            }
          }
        }
      : {
          ok: false,
          problem: { code: 'cloud_account_not_connected', account: 'someone', ...login.named }
        }
  }
}))

const chats = vi.hoisted(() => new Map<string, object>())
vi.mock(
  '../../../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry',
  () => ({
    getStructuredAgentSessionHost: () => ({
      journalReads: async () => null,
      deps: { store: { getRecord: (id: string) => chats.get(id) ?? null } }
    })
  })
)

const first: CloudWorker = {
  agent: 'claude-cloud',
  startedBy: 'chat',
  why: 'long tests',
  commit: 'c0',
  source: 'github',
  accountChoice: 'account-a',
  accountKey: 'login-a'
}

const start = (retried: CloudWorker | null, account?: string) =>
  prepareCloudWorker({} as OrcaRuntimeService, {
    agent: 'claude-cloud',
    why: 'again',
    mode: { mode: 'structured', preferred: 'structured', reason: 'requested', detail: '' },
    worktree: { id: 'worktree', repoId: 'repo' },
    creationTarget: undefined,
    baseBranch: undefined,
    account,
    acceptUnpushed: undefined,
    retried,
    caller: {
      kind: 'session',
      sessionId: 'session',
      orcaSessionId: 'chat',
      terminalHandle: null,
      paneKey: null
    } as unknown as Parameters<typeof prepareCloudWorker>[1]['caller']
  })

beforeEach(() => {
  login.keys = { 'account-a': 'login-a', 'account-b': 'login-b' }
})

it('retries a cloud worker on the account it started on, not the active one', async () => {
  expect(await start(null)).toMatchObject({ accountChoice: 'account-b', accountKey: 'login-b' })
  expect(await start(first)).toMatchObject({ accountChoice: 'account-a', accountKey: 'login-a' })
})

it('refuses a retry that would run on another login', async () => {
  await expect(start(first, 'account-b')).rejects.toMatchObject({ code: 'cloud_account_mismatch' })
  login.keys = { 'account-a': 'login-c', 'account-b': 'login-b' }
  await expect(start(first)).rejects.toMatchObject({ code: 'cloud_account_changed' })
  login.keys = { 'account-b': 'login-b' }
  const refused = await start(first).catch((error: unknown) => error)
  expect(refused).toMatchObject({ code: 'cloud_account_not_connected' })
  // The account's label may be an email.
  expect(String(refused)).toContain('Claude account used: one with no name.')
  expect(String(refused) + JSON.stringify(refused)).not.toContain('someone')
  login.named = { named: true }
  await expect(start(first)).rejects.toThrow('Claude account used: "someone".')
})

it('sends nothing to a chat another login took while it was made', () => {
  chats.set('same', { cloudRun: { accountKey: 'login-a' } })
  chats.set('taken', { cloudRun: { accountKey: 'login-c' } })
  expect(() => requireCloudWorkerLogin(first, 'same')).not.toThrow()
  expect(() => requireCloudWorkerLogin(first, 'taken')).toThrow('Another login')
})
