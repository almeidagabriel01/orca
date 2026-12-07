import { describe, expect, it, vi } from 'vitest'
import { EMPTY_ACCOUNT_SYNC_MANIFEST } from '../../../../shared/agent-accounts/account-sync-manifest'
import {
  hasClaudeRefreshToken,
  type AccountSecretsPayload
} from '../../../../shared/agent-accounts/account-sync-secrets'
import { syncAccountsWithHost, type Call } from './account-sync-observer'

vi.mock('@/store/index', () => ({ useAppStore: vi.fn() }))
vi.mock('@/lib/window-activity/window-visibility-interval', () => ({
  installWindowVisibilityInterval: vi.fn()
}))
vi.mock('../rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: vi.fn() }))
vi.mock('./observations/owner-accounts-stream', () => ({
  readOwnerAccounts: vi.fn(),
  subscribeOwnerAccounts: vi.fn()
}))

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test double for the generic RPC channel.
const asCall = (fn: unknown): Call => fn as Call

const claudePayload = (updatedAt: number, refreshToken = 'rt'): AccountSecretsPayload => ({
  version: 1,
  secrets: [
    {
      provider: 'claude',
      accountId: 'c1',
      contents: JSON.stringify({
        claudeAiOauth: { accessToken: `at-${updatedAt}`, refreshToken, expiresAt: updatedAt }
      }),
      updatedAt
    }
  ]
})

function fakeChannel(localAt: number, remoteAt: number) {
  const calls: {
    kind: string
    method: string
    params: { secrets?: AccountSecretsPayload; refreshExpiring?: boolean }
  }[] = []
  const call = async (
    target: { kind: string },
    method: string,
    params: { secrets?: AccountSecretsPayload; refreshExpiring?: boolean }
  ) => {
    calls.push({ kind: target.kind, method, params })
    if (method === 'accounts.syncPull') {
      return {
        manifest: EMPTY_ACCOUNT_SYNC_MANIFEST,
        secrets: claudePayload(target.kind === 'local' ? localAt : remoteAt)
      }
    }
    if (method === 'accounts.syncApply' && target.kind === 'environment') {
      return {
        manifest: EMPTY_ACCOUNT_SYNC_MANIFEST,
        secretOutcomes: [
          {
            provider: 'claude' as const,
            accountId: 'c1',
            status: localAt > remoteAt ? ('written' as const) : ('older' as const)
          }
        ]
      }
    }
    return { manifest: EMPTY_ACCOUNT_SYNC_MANIFEST }
  }
  return { calls, call: asCall(call) }
}

describe('syncAccountsWithHost', () => {
  it('pulls owner with refreshExpiring, sends full token to owner, and strips refreshToken for follower', async () => {
    const ch = fakeChannel(10, 5)
    expect(await syncAccountsWithHost('env-a', ch.call)).toBe('synced')
    const remotePull = ch.calls.find(
      (c) => c.method === 'accounts.syncPull' && c.kind === 'environment'
    )
    expect(remotePull?.params.refreshExpiring).toBe(true)

    const applies = ch.calls.filter((c) => c.method === 'accounts.syncApply')
    const ownerSecrets = applies.find((a) => a.kind === 'environment')!.params.secrets!
    const followerSecrets = applies.find((a) => a.kind === 'local')!.params.secrets!

    expect(ownerSecrets.role).toBe('owner')
    expect(hasClaudeRefreshToken(ownerSecrets.secrets[0].contents)).toBe(true)

    // Owner accepted local's newer login (10), so follower receives access-only copy of 10 to shed its refreshToken.
    expect(followerSecrets.role).toBe('follower')
    expect(followerSecrets.secrets[0].updatedAt).toBe(10)
    expect(hasClaudeRefreshToken(followerSecrets.secrets[0].contents)).toBe(false)

    expect(await syncAccountsWithHost('env-a', ch.call)).toBe('unchanged')
  })

  it('resends when the token rotates and maps failures without leaking', async () => {
    await syncAccountsWithHost('env-b', fakeChannel(10, 10).call)
    expect(await syncAccountsWithHost('env-b', fakeChannel(20, 10).call)).toBe('synced')
    const missing = asCall(async () => {
      throw Object.assign(new Error('x'), { code: 'method_not_found' })
    })
    expect(await syncAccountsWithHost('env-c', missing)).toBe('unsupported')
    expect(
      await syncAccountsWithHost(
        'env-c',
        asCall(async () => {
          throw new Error('boom')
        })
      )
    ).toBe('failed')
  })
})
