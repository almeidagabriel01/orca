import { describe, expect, it } from 'vitest'
import type { AccountSyncManifest } from '../../shared/agent-accounts/account-sync-manifest'
import type { AccountSyncMeta } from '../../shared/agent-accounts/account-sync-meta'
import {
  applyRemoteManifest,
  buildLocalManifest,
  type AccountSyncMetaStore,
  type AccountSyncPort,
  type SyncLocalAccount
} from './account-sync-reconcile'

function fakePort(initial: SyncLocalAccount[], active: string | null = null) {
  const state = { accounts: [...initial], active, created: new Array<string>(), selectFails: false }
  const port: AccountSyncPort = {
    provider: 'claude',
    listAccounts: () => state.accounts,
    getActiveId: () => state.active,
    createAwaitingCredential: async (a) => {
      state.created.push(a.id)
      state.accounts.push({
        id: a.id,
        email: a.email,
        displayName: a.displayName,
        updatedAt: a.updatedAt
      })
    },
    remove: async (id) => {
      state.accounts = state.accounts.filter((a) => a.id !== id)
      if (state.active === id) {
        state.active = null
      }
    },
    rename: async (id, name) => {
      state.accounts = state.accounts.map((a) => (a.id === id ? { ...a, displayName: name } : a))
    },
    reorder: (ids) => {
      state.accounts = ids.map((id) => state.accounts.find((a) => a.id === id)!)
    },
    select: async (id) => {
      if (state.selectFails) {
        throw new Error('needs sign-in')
      }
      state.active = id
    }
  }
  return { port, state }
}

function memoryMeta(): AccountSyncMetaStore & { value: AccountSyncMeta | undefined } {
  const store: AccountSyncMetaStore & { value: AccountSyncMeta | undefined } = {
    value: undefined,
    get: () => store.value,
    set: (m: AccountSyncMeta) => {
      store.value = m
    }
  }
  return store
}

const FUTURE = 9_000_000_000_000

const acc = (
  id: string,
  updatedAt: number,
  displayName: string | null = null
): SyncLocalAccount => ({
  id,
  email: `${id}@x.dev`,
  displayName,
  updatedAt
})

const remoteOf = (m: Partial<AccountSyncManifest>): AccountSyncManifest => ({
  version: 1,
  accounts: [],
  active: [],
  ui: null,
  ...m
})

const synced = (id: string, over: Partial<AccountSyncManifest['accounts'][number]> = {}) => ({
  provider: 'claude' as const,
  id,
  email: `${id}@x.dev`,
  displayName: null,
  order: 0,
  revision: 0,
  updatedAt: 100,
  deleted: false,
  ...over
})

describe('buildLocalManifest', () => {
  it('lists accounts in order and stamps a removal on the next build', () => {
    const { port, state } = fakePort([acc('a', 10), acc('b', 20)], 'a')
    const meta = memoryMeta()
    const first = buildLocalManifest([port], meta, 1000)
    expect(first.accounts.map((a) => [a.id, a.order, a.deleted])).toEqual([
      ['a', 0, false],
      ['b', 1, false]
    ])
    expect(first.active).toEqual([{ provider: 'claude', accountId: 'a', updatedAt: 1000 }])

    state.accounts = [acc('a', 10)]
    state.active = 'a'
    const second = buildLocalManifest([port], meta, 2000)
    expect(second.accounts.find((a) => a.id === 'b')).toMatchObject({
      deleted: true,
      updatedAt: 2000
    })
    // Selection did not change, so its stamp stays.
    expect(second.active[0]!.updatedAt).toBe(1000)
  })
})

describe('applyRemoteManifest', () => {
  it('creates an unknown remote account as awaiting credential and selects the newer active', async () => {
    const { port, state } = fakePort([acc('a', 10)], 'a')
    const meta = memoryMeta()
    await applyRemoteManifest(
      [port],
      meta,
      remoteOf({
        accounts: [synced('b', { order: 1, displayName: 'Work' })],
        active: [{ provider: 'claude', accountId: 'b', updatedAt: FUTURE }]
      })
    )
    expect(state.created).toEqual(['b'])
    expect(state.accounts.find((a) => a.id === 'b')?.displayName).toBe('Work')
    expect(state.active).toBe('b')
  })

  it('removes a local account the remote deleted later, and keeps one edited after', async () => {
    const { port, state } = fakePort([acc('a', 10), acc('b', 500)])
    await applyRemoteManifest(
      [port],
      memoryMeta(),
      remoteOf({
        accounts: [
          synced('a', { deleted: true, updatedAt: 50 }),
          synced('b', { deleted: true, updatedAt: 50 })
        ]
      })
    )
    expect(state.accounts.map((a) => a.id)).toEqual(['b'])
  })

  it('renames and reorders to match the newer remote', async () => {
    const { port, state } = fakePort([acc('a', 10), acc('b', 10)])
    await applyRemoteManifest(
      [port],
      memoryMeta(),
      remoteOf({
        accounts: [
          synced('a', { order: 1, updatedAt: 20, displayName: 'A!' }),
          synced('b', { order: 0, updatedAt: 20 })
        ]
      })
    )
    expect(state.accounts.map((a) => [a.id, a.displayName])).toEqual([
      ['b', null],
      ['a', 'A!']
    ])
  })

  it('does not resurrect an account removed locally, and is idempotent', async () => {
    const { port, state } = fakePort([acc('a', 10), acc('b', 10)])
    const meta = memoryMeta()
    buildLocalManifest([port], meta, 1000)
    state.accounts = [acc('a', 10)]
    const remote = remoteOf({ accounts: [synced('b', { updatedAt: 500 })] })
    const first = await applyRemoteManifest([port], meta, remote, 2000)
    expect(state.created).toEqual([])
    const second = await applyRemoteManifest([port], meta, remote, 3000)
    expect(second.accounts).toEqual(first.accounts)
  })

  it('keeps going when selecting an account that still awaits its credential fails', async () => {
    const { port, state } = fakePort([acc('a', 10)], 'a')
    state.selectFails = true
    await applyRemoteManifest(
      [port],
      memoryMeta(),
      remoteOf({
        accounts: [synced('b')],
        active: [{ provider: 'claude', accountId: 'b', updatedAt: FUTURE }]
      })
    )
    expect(state.active).toBe('a')
    expect(state.created).toEqual(['b'])
  })
})
