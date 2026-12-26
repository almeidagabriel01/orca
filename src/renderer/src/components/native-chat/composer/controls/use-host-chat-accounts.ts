import { useCallback, useMemo, useState } from 'react'
import { useAccountOwnerUsage } from '@/components/status-bar/usage/use-owner-usage-rate-limits'
import { fetchProviderAccountsSnapshot } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import {
  applyOwnerAccountsSnapshot,
  currentOwnerAccountsStream
} from '@/runtime/provider-accounts/observations/owner-accounts-stream'
import type { AccountOwner } from '@/runtime/provider-accounts/ownership/wsl-host-account-owner'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useHostAgentAccountLabels, type AccountsRead } from './host-agent-account-labels'
import { useHostProviderAccountsRead } from './host-claude-chat-accounts'
import { selectChatHostAntigravityAccount } from './native-chat-antigravity-select'

/** The accounts and usage of a chat's host, as its account menus list them. */
export function useHostChatAccounts(target: RuntimeClientTarget, agents: readonly string[]) {
  const [revision, setRevision] = useState(0)
  // A remote host's list is read again through its accounts stream in `refresh`.
  const read = useHostProviderAccountsRead(target, target.kind === 'local' ? revision : 0)
  const owner = useMemo<AccountOwner>(() => ({ target, wslHostDistro: null }), [target])
  const ownerUsage = useAccountOwnerUsage(owner, useAppStoreKey('rateLimits'))
  const host = useHostAgentAccountLabels(target, agents, revision)
  const accounts = ownerUsage.accounts ?? read.snapshot
  /** Reads the lists again, as a menu does when it opens. */
  const refresh = useCallback((): void => {
    setRevision((current) => current + 1)
    if (target.kind === 'local') {
      void appStoreActions.fetchInactiveClaudeAccountUsage()
      void appStoreActions.fetchInactiveCodexAccountUsage()
      return
    }
    const stream = currentOwnerAccountsStream(target.environmentId)
    void fetchProviderAccountsSnapshot(target)
      .then((snapshot) => applyOwnerAccountsSnapshot(target.environmentId, snapshot, stream))
      .catch((error: unknown) => console.warn('[native-chat] Provider accounts unavailable', error))
  }, [target])
  const readOf = (agent: string): AccountsRead => {
    if (agent !== 'claude' && agent !== 'codex') {
      return host.reads[agent] ?? 'ready'
    }
    if (accounts) {
      return accounts.failedProviders?.includes(agent) ? 'failed' : 'ready'
    }
    return read.failed ? 'failed' : 'loading'
  }
  return {
    accounts,
    usage: ownerUsage.rateLimits,
    accountLabels: host.labels,
    antigravityAccounts: host.antigravityAccounts,
    selectAntigravity: (accountId: string) =>
      selectChatHostAntigravityAccount(target, host.antigravity, accountId),
    readOf,
    refresh
  }
}

export type HostChatAccounts = ReturnType<typeof useHostChatAccounts>
