import { describe, expect, it } from 'vitest'
import { buildSyncedUiBlock, syncedUiUpdatesFromBlock, touchesSyncedUi } from './account-sync-ui'
import { mergeAccountSyncManifests, EMPTY_ACCOUNT_SYNC_MANIFEST } from './account-sync-manifest'

const man = (ui: ReturnType<typeof buildSyncedUiBlock>) => ({
  ...EMPTY_ACCOUNT_SYNC_MANIFEST,
  ui
})

describe('account sync ui block', () => {
  it('is null until the toggles were edited locally', () => {
    expect(buildSyncedUiBlock({ statusBarShowFable: false })).toBeNull()
  })

  it('round-trips: Mac edit reaches VPS, VPS edit wins back when newer', () => {
    const mac = {
      statusBarShowFable: false,
      usagePercentageDisplay: 'remaining' as const,
      syncedUiPreferencesUpdatedAt: 100
    }
    const vps = { syncedUiPreferencesUpdatedAt: 50 }
    const merged1 = mergeAccountSyncManifests(
      man(buildSyncedUiBlock(vps)),
      man(buildSyncedUiBlock(mac))
    )
    const onVps = syncedUiUpdatesFromBlock(merged1.ui, vps)!
    expect(onVps.statusBarShowFable).toBe(false)
    expect(onVps.usagePercentageDisplay).toBe('remaining')
    expect(onVps.syncedUiPreferencesUpdatedAt).toBe(100)
    // Mac already has it: no update.
    expect(syncedUiUpdatesFromBlock(merged1.ui, mac)).toBeNull()

    const vpsEdited = {
      ...vps,
      ...onVps,
      statusBarShowFable: true,
      syncedUiPreferencesUpdatedAt: 200
    }
    const merged2 = mergeAccountSyncManifests(
      man(buildSyncedUiBlock(mac)),
      man(buildSyncedUiBlock(vpsEdited))
    )
    expect(syncedUiUpdatesFromBlock(merged2.ui, mac)!.statusBarShowFable).toBe(true)
    expect(syncedUiUpdatesFromBlock(merged2.ui, vpsEdited)).toBeNull()
  })

  it('normalizes garbage from the remote', () => {
    const values: Record<string, unknown> = {
      statusBarUsageMode: 'nope',
      statusBarUsageWindows: 42
    }
    const u = syncedUiUpdatesFromBlock({ values, updatedAt: 5 }, {})!
    expect(u.statusBarUsageMode).toBe('compact')
  })

  it('touchesSyncedUi ignores unchanged and unrelated keys', () => {
    expect(touchesSyncedUi({ statusBarShowFable: true }, { statusBarShowFable: true })).toBe(false)
    expect(touchesSyncedUi({ statusBarShowFable: false }, { statusBarShowFable: true })).toBe(true)
    expect(touchesSyncedUi({ statusBarVisible: false }, {})).toBe(false)
  })
})
