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
    const m = mergeAccountSyncManifests(
      man([acc({ id: 'a' })]),
      man([acc({ id: 'b', email: 'b@y.z' })])
    )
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

  describe('same login under different ids', () => {
    // The VPS minted 83bc..., the Mac 8ac2... for the same login; org is unknown on the synced copy.
    const vps = acc({ id: '83bc', email: 'Me@Y.z', organization: 'org-1', updatedAt: 100 })
    const mac = acc({ id: '8ac2', email: 'me@y.z ', organization: null, updatedAt: 200, order: 1 })
    const codex = (id: string) => acc({ provider: 'codex', id, email: 'me@y.z' })

    it('collapses a Claude pair into the smallest id and keeps the other as alias', () => {
      const m = mergeAccountSyncManifests(man([vps]), man([mac]))
      expect(m.accounts).toHaveLength(1)
      expect(m.accounts[0]).toMatchObject({ id: '83bc', aliases: ['8ac2'], organization: 'org-1' })
      // the newest edit of either id speaks for the login
      expect(m.accounts[0].updatedAt).toBe(200)
    })
    it('collapses a Codex pair, never across providers', () => {
      const m = mergeAccountSyncManifests(man([codex('x2'), vps]), man([codex('x1')]))
      expect(m.accounts.map((a) => [a.provider, a.id, a.aliases])).toEqual([
        ['claude', '83bc', undefined],
        ['codex', 'x1', ['x2']]
      ])
    })
    it('an account without a known email only matches itself', () => {
      const m = mergeAccountSyncManifests(
        man([acc({ id: 'p', email: null }), acc({ id: 'q', email: null })]),
        man([acc({ id: 'r', email: '' })])
      )
      expect(m.accounts.map((a) => a.id)).toEqual(['p', 'q', 'r'])
    })
    it('two known organizations on one email stay separate accounts', () => {
      const m = mergeAccountSyncManifests(
        man([acc({ id: 'a', organization: 'o1' }), acc({ id: 'b', organization: 'o2' })]),
        man([acc({ id: 'c', organization: null })])
      )
      expect(m.accounts.map((a) => a.id)).toEqual(['a', 'b', 'c'])
    })
    it('maps a selection naming an alias to the surviving id', () => {
      const m = mergeAccountSyncManifests(
        man([vps], { active: [{ provider: 'claude', accountId: '83bc', updatedAt: 1 }] }),
        man([mac], { active: [{ provider: 'claude', accountId: '8ac2', updatedAt: 2 }] })
      )
      expect(m.active).toEqual([{ provider: 'claude', accountId: '83bc', updatedAt: 2 }])
    })
    it('is commutative and idempotent, also when re-merged with its own inputs', () => {
      const a = man([vps, mac])
      const b = man([mac, acc({ id: '6867', email: 'other@y.z' })])
      const ab = mergeAccountSyncManifests(a, b)
      expect(ab).toEqual(mergeAccountSyncManifests(b, a))
      expect(mergeAccountSyncManifests(ab, ab)).toEqual(ab)
      expect(mergeAccountSyncManifests(ab, man([mac]))).toEqual(ab)
      expect(mergeAccountSyncManifests(man([vps]), ab)).toEqual(ab)
    })
    it('an alias removal never removes the surviving account', () => {
      const m = mergeAccountSyncManifests(
        man([vps, mac]),
        man([acc({ id: '8ac2', deleted: true, updatedAt: 300 })])
      )
      expect(m.accounts.filter((a) => !a.deleted).map((a) => a.id)).toEqual(['83bc'])
    })
  })
})
