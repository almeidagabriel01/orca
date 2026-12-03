import { describe, expect, it, vi } from 'vitest'
import { EMPTY_ACCOUNT_SYNC_MANIFEST } from '../../../../shared/agent-accounts/account-sync-manifest'
import { syncAccountsWithHost } from './account-sync-observer'

vi.mock('@/store/index', () => ({ useAppStore: vi.fn() }))
vi.mock('../rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: vi.fn() }))
vi.mock('./observations/owner-accounts-stream', () => ({
  readOwnerAccounts: vi.fn(),
  subscribeOwnerAccounts: vi.fn()
}))

const secrets = (updatedAt: number) => ({
  version: 1 as const,
  secrets: [
    {
      provider: 'claude' as const,
      accountId: 'c1',
      contents: '{"t":"x"}',
      updatedAt
    }
  ]
})

function fakeChannel(localAt: number, remoteAt: number) {
  const calls: { kind: string; method: string; params: unknown }[] = []
  const call = async (target: { kind: string }, method: string, params: unknown) => {
    calls.push({ kind: target.kind, method, params })
    if (method === 'accounts.syncPull') {
      return {
        manifest: EMPTY_ACCOUNT_SYNC_MANIFEST,
        secrets: secrets(target.kind === 'local' ? localAt : remoteAt)
      }
    }
    return { manifest: EMPTY_ACCOUNT_SYNC_MANIFEST }
  }
  return { calls, call: call as never }
}

describe('syncAccountsWithHost', () => {
  it('sends each side the other side secrets and skips an unchanged repeat', async () => {
    const ch = fakeChannel(10, 5)
    expect(await syncAccountsWithHost('env-a', ch.call)).toBe('synced')
    const applies = ch.calls.filter((c) => c.method === 'accounts.syncApply')
    expect(applies.map((a) => a.kind).sort()).toEqual(['environment', 'local'])
    expect(
      (
        applies.find((a) => a.kind === 'environment')!.params as {
          secrets: unknown
        }
      ).secrets
    ).toEqual(secrets(10))
    expect(
      (applies.find((a) => a.kind === 'local')!.params as { secrets: unknown }).secrets
    ).toEqual(secrets(5))
    expect(await syncAccountsWithHost('env-a', ch.call)).toBe('unchanged')
  })

  it('resends when the token rotates and maps failures without leaking', async () => {
    await syncAccountsWithHost('env-b', fakeChannel(10, 10).call)
    expect(await syncAccountsWithHost('env-b', fakeChannel(20, 10).call)).toBe('synced')
    const missing = (async () => {
      throw Object.assign(new Error('x'), { code: 'method_not_found' })
    }) as never
    expect(await syncAccountsWithHost('env-c', missing)).toBe('unsupported')
    expect(
      await syncAccountsWithHost('env-c', (async () => {
        throw new Error('boom')
      }) as never)
    ).toBe('failed')
  })
})
