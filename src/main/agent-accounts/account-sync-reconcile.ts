import {
  mergeAccountSyncManifests,
  type AccountSyncManifest,
  type SyncedAccount,
  type SyncedAccountProvider
} from '../../shared/agent-accounts/account-sync-manifest'
import type { AccountSyncMeta } from '../../shared/agent-accounts/account-sync-meta'

// Metadata only: identity, name, order, active selection. Credentials travel separately.

export type SyncLocalAccount = {
  id: string
  email: string | null
  displayName: string | null
  /** Newest of the account's own edit and its name's edit. */
  updatedAt: number
  /** Claude organization uuid or Codex workspace id, when known. */
  organization?: string | null
  /** No credential yet (created from a sync): the last choice to stand for its login. */
  awaitingCredential?: boolean
}

/** What a provider service exposes so the sync can read and change its accounts. */
export type AccountSyncPort = {
  provider: SyncedAccountProvider
  /** Host accounts in display order; WSL accounts are host-local paths and never sync. */
  listAccounts(): SyncLocalAccount[]
  getActiveId(): string | null
  /** Records the account with no credential; it stays 'awaitingCredential' until a sign-in. */
  createAwaitingCredential(account: SyncedAccount): Promise<void>
  remove(id: string): Promise<void>
  rename(id: string, displayName: string | null): Promise<void>
  /** `ids` holds every live synced account, in the wanted order. */
  reorder(ids: string[]): void
  select(id: string | null): Promise<void>
}

export type AccountSyncMetaStore = {
  get(): AccountSyncMeta | undefined
  set(meta: AccountSyncMeta): void
}

const keyOf = (provider: SyncedAccountProvider, id: string): string => `${provider}:${id}`

const EMPTY_META: AccountSyncMeta = { known: {}, tombstones: {}, active: {} }

/** Reads local state into a manifest, stamping removals and selection changes since the last sync. */
export function buildLocalManifest(
  ports: AccountSyncPort[],
  metaStore: AccountSyncMetaStore,
  now = Date.now()
): AccountSyncManifest {
  const meta: AccountSyncMeta = structuredClone(metaStore.get() ?? EMPTY_META)
  const accounts: SyncedAccount[] = []
  const active: AccountSyncManifest['active'] = []
  for (const port of ports) {
    const alive = new Set<string>()
    port.listAccounts().forEach((a, order) => {
      alive.add(keyOf(port.provider, a.id))
      accounts.push({
        provider: port.provider,
        id: a.id,
        email: a.email,
        displayName: a.displayName,
        order,
        revision: 0,
        updatedAt: a.updatedAt,
        deleted: false,
        ...(a.organization ? { organization: a.organization } : {})
      })
    })
    for (const key of Object.keys(meta.known)) {
      if (key.startsWith(`${port.provider}:`) && !alive.has(key)) {
        delete meta.known[key]
        meta.tombstones[key] ??= now
      }
    }
    for (const key of alive) {
      meta.known[key] = true
      delete meta.tombstones[key]
    }
    for (const [key, deletedAt] of Object.entries(meta.tombstones)) {
      if (key.startsWith(`${port.provider}:`)) {
        accounts.push({
          provider: port.provider,
          id: key.slice(port.provider.length + 1),
          email: null,
          displayName: null,
          order: 0,
          revision: 0,
          updatedAt: deletedAt,
          deleted: true
        })
      }
    }
    const current = port.getActiveId()
    const stamped = meta.active[port.provider]
    if (!stamped || stamped.accountId !== current) {
      meta.active[port.provider] = { accountId: current, updatedAt: now }
    }
    active.push({ provider: port.provider, ...meta.active[port.provider]! })
  }
  metaStore.set(meta)
  return { version: 1, accounts, active, ui: null }
}

/**
 * Merges `remote` into local state (newest updatedAt wins per account) and applies the difference:
 * create, rename, remove, reorder, select. Returns the merged manifest for the caller to apply back.
 */
export async function applyRemoteManifest(
  ports: AccountSyncPort[],
  metaStore: AccountSyncMetaStore,
  remote: AccountSyncManifest,
  now = Date.now()
): Promise<AccountSyncManifest> {
  const merged = mergeAccountSyncManifests(buildLocalManifest(ports, metaStore, now), remote)
  const meta: AccountSyncMeta = structuredClone(metaStore.get() ?? EMPTY_META)
  for (const port of ports) {
    const wanted = merged.accounts.filter((a) => a.provider === port.provider)
    // Local ids standing for a synced account: itself and its aliases. The one that has its
    // credential speaks for the login; a duplicate is never created next to an existing alias.
    const localMembers = (account: SyncedAccount) => {
      const have = new Map(port.listAccounts().map((a) => [a.id, a]))
      return [account.id, ...(account.aliases ?? [])]
        .flatMap((id) => have.get(id) ?? [])
        .sort(
          (a, b) =>
            Number(!!a.awaitingCredential) - Number(!!b.awaitingCredential) ||
            a.id.localeCompare(b.id)
        )
    }
    for (const account of wanted) {
      const key = keyOf(port.provider, account.id)
      const members = localMembers(account)
      const have = members[0]
      if (account.deleted) {
        meta.tombstones[key] = Math.max(meta.tombstones[key] ?? 0, account.updatedAt)
        if (have) {
          await port.remove(account.id)
          delete meta.known[key]
        }
        continue
      }
      if (!have) {
        await port.createAwaitingCredential(account)
        delete meta.tombstones[key]
        meta.known[key] = true
        continue
      }
      if (have.displayName !== account.displayName) {
        await port.rename(have.id, account.displayName)
      }
      for (const member of members) {
        meta.known[keyOf(port.provider, member.id)] = true
        delete meta.tombstones[keyOf(port.provider, member.id)]
      }
    }
    const order = wanted.filter((a) => !a.deleted).flatMap((a) => localMembers(a).map((m) => m.id))
    if (
      order.join() !==
      port
        .listAccounts()
        .map((a) => a.id)
        .join()
    ) {
      port.reorder(order)
    }
    const sel = merged.active.find((s) => s.provider === port.provider)
    const target = sel?.accountId ? wanted.find((a) => a.id === sel.accountId && !a.deleted) : null
    // The selection names a login; a host already on any alias of it keeps the account its bots use.
    const members = target ? localMembers(target) : []
    const current = port.getActiveId()
    if (
      sel &&
      !(current !== null && members.some((m) => m.id === current)) &&
      sel.accountId !== current
    ) {
      const next = members[0]?.id ?? sel.accountId
      try {
        await port.select(next)
        meta.active[port.provider] = {
          accountId: next,
          updatedAt: sel.updatedAt
        }
      } catch (error) {
        // An account still awaiting its credential cannot be selected yet; the next sync retries.
        console.warn(`[account-sync] Could not select the synced ${port.provider} account:`, error)
      }
    }
  }
  metaStore.set(meta)
  return merged
}
