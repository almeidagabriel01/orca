import type { SyncedAccountProvider } from './account-sync-manifest'

// Why: the managed-account settings keep no removal or selection timestamps, which the sync merge
// needs. Stamped lazily when a manifest is built, so no account-change path has to know about sync.
export type AccountSyncMeta = {
  /** `provider:id` keys seen alive at the last sync; one that vanished was removed locally. */
  known: Record<string, true>
  /** `provider:id` → epoch ms of the removal. */
  tombstones: Record<string, number>
  active: Partial<Record<SyncedAccountProvider, { accountId: string | null; updatedAt: number }>>
}

export type AccountSyncSettings = { accountSyncMeta?: AccountSyncMeta }
