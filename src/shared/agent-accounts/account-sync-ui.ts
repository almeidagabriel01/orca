import type { PersistedUIState } from '../orca-profiles/persisted-ui-state-types'
import { normalizeStatusBarUsagePreferences } from '../status-bar/status-bar-usage-preferences'
import type { AccountSyncManifest, SyncedUiPreferences } from './account-sync-manifest'

export const SYNCED_UI_KEYS = [
  'usagePercentageDisplay',
  'statusBarUsageMode',
  'statusBarUsageAccounts',
  'statusBarUsageWindows',
  'statusBarShowFable',
  'claudeIdleRenewalMinutes',
  'statusBarShowAntigravityClaudeGpt',
  'statusBarUsageFormat',
  'statusBarUsageOrder'
] as const satisfies readonly (keyof SyncedUiPreferences)[]

/** True when `updates` changes any synced toggle relative to `previous` (callers then stamp the time). */
export function touchesSyncedUi(
  updates: Partial<PersistedUIState>,
  previous: Partial<PersistedUIState>
): boolean {
  return SYNCED_UI_KEYS.some(
    (k) => k in updates && JSON.stringify(updates[k]) !== JSON.stringify(previous[k])
  )
}

/** Manifest `ui` block from local state; null until the user ever edited the toggles here. */
export function buildSyncedUiBlock(ui: Partial<PersistedUIState>): AccountSyncManifest['ui'] {
  if (!ui.syncedUiPreferencesUpdatedAt) {
    return null
  }
  return {
    values: normalizeStatusBarUsagePreferences(ui),
    updatedAt: ui.syncedUiPreferencesUpdatedAt
  }
}

/**
 * UI updates for a merged manifest block, or null when local is already as new (last writer wins).
 * The result carries the remote timestamp so applying it never re-stamps with "now".
 */
export function syncedUiUpdatesFromBlock(
  block: AccountSyncManifest['ui'],
  ui: Partial<PersistedUIState>
): Partial<PersistedUIState> | null {
  if (!block || block.updatedAt <= (ui.syncedUiPreferencesUpdatedAt ?? 0)) {
    return null
  }
  // Receiver re-normalizes; missing keys fall back to defaults of the local normalizers.
  const merged = normalizeStatusBarUsagePreferences({
    ...normalizeStatusBarUsagePreferences(ui),
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: every field goes through the normalizers right below.
    ...(block.values as Partial<SyncedUiPreferences>)
  })
  return { ...merged, syncedUiPreferencesUpdatedAt: block.updatedAt }
}
