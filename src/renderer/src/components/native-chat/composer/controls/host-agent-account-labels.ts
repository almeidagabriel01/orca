import { useEffect, useState } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { AntigravityAccountState } from '../../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import type { ManagedDataAccountsState } from '../../../../../../shared/agent-accounts/managed-account-types'
import {
  antigravityAccountName,
  antigravityChatAccountLabel
} from '../../../../../../shared/agent-accounts/antigravity/antigravity-account-label'
import type { AccountNames } from '../../../../../../shared/agent-accounts/account-names'
import { getAccountDisplayName } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import {
  MAIN_AGY_LOGIN_ID,
  type AntigravitySwitchAccount
} from './native-chat-agent-switch-account-rows'

/** How a host's account list stands. */
export type AccountsRead = 'loading' | 'failed' | 'ready'

type DataSnapshot = {
  opencode?: ManagedDataAccountsState
  devin?: ManagedDataAccountsState
}

/** The selected OpenCode/Devin profile's label, else the own login's name; undefined when unnamed. */
export function managedDataAccountLabel(
  state: ManagedDataAccountsState | undefined
): string | undefined {
  if (!state) {
    return undefined
  }
  const active = state.accounts.find((account) => account.id === state.activeAccountId)
  return active ? active.label : state.systemDefaultLabel
}

/** Every Antigravity login a chat can move to: the saved accounts plus agy's own (main) login
 *  when it is signed in as an account that isn't saved. Listed even while new chats run on
 *  Orca's sign-in, so a chat can always pick one. */
export function antigravitySwitchAccounts(
  state: AntigravityAccountState | null,
  names: AccountNames | null | undefined
): AntigravitySwitchAccount[] | undefined {
  if (!state) {
    return undefined
  }
  const saved = state.accounts.map((account) => ({
    id: account.id,
    label:
      getAccountDisplayName({
        displayName: account.displayName ?? antigravityAccountName(names, account.email),
        email: account.email
      }) ??
      account.subject ??
      account.id,
    selected: account.id === state.selectedAccountId
  }))
  const current = state.currentAccount
  // agy's stored email names an unmanaged login even without a Google subject (`identityKnown`).
  const email = current && !current.unread ? current.email : null
  if (!email || state.activeAccountId || state.accounts.some((a) => a.email === email)) {
    return saved
  }
  const label = getAccountDisplayName({
    displayName: antigravityAccountName(names, email),
    email
  })
  return [
    {
      id: MAIN_AGY_LOGIN_ID,
      label: label ?? email,
      selected: !saved.some((a) => a.selected),
      main: true
    },
    ...saved
  ]
}

/** What the host's Antigravity, OpenCode and Devin accounts are called, for the agents offered.
 *  Reads only lists (never agy's keychain); a host that can't answer keeps "Host account". */
export function useHostAgentAccountLabels(
  target: RuntimeClientTarget,
  agents: readonly string[],
  revision = 0
): {
  labels: Partial<Record<string, string>>
  antigravity: AntigravityAccountState | null
  antigravityAccounts?: AntigravitySwitchAccount[]
  /** How each asked list stands: absent for an agent whose host account has no list. */
  reads: Partial<Record<string, AccountsRead>>
} {
  const names = useAppStoreKey('settings', (settings) => settings?.accountNames)
  const wantsAgy = agents.includes('antigravity')
  const wantsData = agents.includes('opencode') || agents.includes('devin')
  const [agy, setAgy] = useState<AntigravityAccountState | null>(null)
  const [data, setData] = useState<DataSnapshot | null>(null)
  const [failed, setFailed] = useState<{ agy?: boolean; data?: boolean }>({})
  useEffect(() => {
    let current = true
    if (wantsAgy) {
      // Not a user action: never wake a host Orca stopped idle.
      callRuntimeRpc(
        target,
        'accounts.antigravityList',
        { runtime: 'host' },
        { background: true, timeoutMs: 20_000 }
      )
        // Why: a host without this method (older build, test double) answers without an account list.
        .then((next) => {
          if (current) {
            const listed = Array.isArray(next?.accounts)
            setAgy(listed ? next : null)
            setFailed((previous) => ({ ...previous, agy: !listed }))
          }
        })
        .catch(() => current && setFailed((previous) => ({ ...previous, agy: true })))
    }
    if (wantsData) {
      callRuntimeRpc(target, 'accounts.listData', undefined, {
        background: true
      })
        .then((next) => {
          if (current) {
            setData(next)
            setFailed((previous) => ({ ...previous, data: false }))
          }
        })
        .catch(() => current && setFailed((previous) => ({ ...previous, data: true })))
    }
    return () => {
      current = false
    }
  }, [target, wantsAgy, wantsData, revision])
  const labels: Partial<Record<string, string>> = {}
  const agyLabel = antigravityChatAccountLabel(agy, names)
  if (agyLabel) {
    labels.antigravity = agyLabel
  }
  for (const provider of ['opencode', 'devin'] as const) {
    const label = managedDataAccountLabel(data?.[provider])
    if (label) {
      labels[provider] = label
    }
  }
  const antigravityAccounts = antigravitySwitchAccounts(agy, names)
  const dataRead = data ? 'ready' : failed.data ? 'failed' : 'loading'
  return {
    labels,
    antigravity: agy,
    reads: {
      ...(wantsAgy ? { antigravity: agy ? 'ready' : failed.agy ? 'failed' : 'loading' } : {}),
      ...(wantsData ? { opencode: dataRead, devin: dataRead } : {})
    },
    ...(antigravityAccounts ? { antigravityAccounts } : {})
  }
}
