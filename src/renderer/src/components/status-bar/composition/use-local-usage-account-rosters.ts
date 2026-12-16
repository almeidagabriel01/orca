import { useEffect, useState } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { AntigravityAccountState } from '../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import {
  emptyClaudeAccountsState,
  emptyCodexAccountsState
} from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import { callAntigravityAccounts } from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'
import { useProviderAccountList } from '../accounts/use-provider-account-list'
import { getClaudeAccountRosterSyncKey } from '../accounts/provider-account-sync-key'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const LOCAL: RuntimeClientTarget = { kind: 'local' }
const HOST_TARGET = { runtime: 'host', wslDistro: null } as const
const EMPTY_CLAUDE = emptyClaudeAccountsState()
const EMPTY_CODEX = emptyCodexAccountsState()

/** This device's account rosters, which carry what Settings lacks, e.g. System default's login. */
export function useLocalUsageAccountRosters(enabled: boolean) {
  // Why this device's roster only: the caller reads a remote owner's from its own stream.
  const claudeKey = useAppStoreKey('settings', getClaudeAccountRosterSyncKey)
  const codexKey = useAppStoreKey(
    'settings',
    (settings) =>
      `${settings?.activeCodexManagedAccountId ?? 'system'}:${(settings?.codexManagedAccounts ?? []).map((account) => `${account.id}:${account.updatedAt}`).join('|')}`
  )
  const claude = useProviderAccountList('claude', LOCAL, claudeKey, EMPTY_CLAUDE, enabled).accounts
  const codex = useProviderAccountList('codex', LOCAL, codexKey, EMPTY_CODEX, enabled).accounts
  const [antigravity, setAntigravity] = useState<AntigravityAccountState | undefined>(undefined)

  useEffect(() => {
    if (!enabled) {
      return
    }
    let cancelled = false
    void callAntigravityAccounts(LOCAL, HOST_TARGET, 'List')
      .then((state) => {
        if (!cancelled) {
          setAntigravity(state)
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [enabled])

  return { claude, codex, antigravity }
}
