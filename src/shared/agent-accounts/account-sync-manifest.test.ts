import { describe, expect, it } from 'vitest'
import {
  mergeAccountSyncManifests,
  EMPTY_ACCOUNT_SYNC_MANIFEST,
  type AccountSyncManifest,
  type SyncedAccount
} from './account-sync-manifest'

const acc = (over: Partial<SyncedAccount> = {}): SyncedAccount => ({
  provider: 'claude',
  id: 'a',
  email: 'x@y.z',
  displayName: null,
  order: 0,
  revision: 1,
  updatedAt: 100,
  deleted: false,
  ...over
})
const man = (
  accounts: SyncedAccount[],
  rest: Partial<AccountSyncManifest> = {}
): AccountSyncManifest => ({
  ...EMPTY_ACCOUNT_SYNC_MANIFEST,
  accounts,
  ...rest
})

describe('mergeAccountSyncManifests', () => {
  it('unions accounts added on each side', () => {
    const m = mergeAccountSyncManifests(man([acc({ id: 'a' })]), man([acc({ id: 'b' })]))
    expect(m.accounts.map((a) => a.id)).toEqual(['a', 'b'])
  })
  it('newest edit wins (rename)', () => {
    const m = mergeAccountSyncManifests(
      man([acc({ displayName: 'old' })]),
      man([acc({ displayName: 'new', updatedAt: 200, revision: 2 })])
    )
    expect(m.accounts[0].displayName).toBe('new')
  })
  it('removal beats an older edit, newer edit beats removal', () => {
    const removed = acc({ deleted: true, updatedAt: 150 })
    expect(
      mergeAccountSyncManifests(man([removed]), man([acc({ updatedAt: 120 })])).accounts[0].deleted
    ).toBe(true)
    expect(
      mergeAccountSyncManifests(man([removed]), man([acc({ updatedAt: 200 })])).accounts[0].deleted
    ).toBe(false)
  })
  it('tie on updatedAt: removal wins', () => {
    const m = mergeAccountSyncManifests(man([acc({ deleted: true })]), man([acc()]))
    expect(m.accounts[0].deleted).toBe(true)
  })
  it('is commutative and idempotent', () => {
    const a = man([acc({ id: 'a', displayName: 'A' })], {
      active: [{ provider: 'claude', accountId: 'a', updatedAt: 5 }]
    })
    const b = man(
      [acc({ id: 'a', updatedAt: 300, displayName: 'B' }), acc({ id: 'c', order: 1 })],
      {
        active: [{ provider: 'claude', accountId: 'c', updatedAt: 9 }]
      }
    )
    const ab = mergeAccountSyncManifests(a, b)
    expect(ab).toEqual(mergeAccountSyncManifests(b, a))
    expect(mergeAccountSyncManifests(ab, ab)).toEqual(ab)
  })
  it('newest active selection wins; a removed account cannot stay active', () => {
    const m = mergeAccountSyncManifests(
      man([acc({ deleted: true, updatedAt: 50 })], {
        active: [{ provider: 'claude', accountId: 'a', updatedAt: 10 }]
      }),
      man([], {
        active: [{ provider: 'claude', accountId: null, updatedAt: 5 }]
      })
    )
    expect(m.active).toEqual([{ provider: 'claude', accountId: null, updatedAt: 10 }])
  })
  it('ui block: newest wins, null side yields the other', () => {
    const ui = (updatedAt: number, f: boolean) => ({
      values: { statusBarShowFable: f },
      updatedAt
    })
    expect(
      mergeAccountSyncManifests(man([], { ui: ui(1, true) }), man([], { ui: ui(2, false) })).ui
        ?.values.statusBarShowFable
    ).toBe(false)
    expect(mergeAccountSyncManifests(man([]), man([], { ui: ui(1, true) })).ui?.updatedAt).toBe(1)
  })
})
