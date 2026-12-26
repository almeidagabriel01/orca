import { useEffect, useState } from 'react'
import {
  fetchProviderAccountsSnapshot,
  type ProviderAccountsSnapshot
} from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import {
  getAccountDisplayName,
  getSystemDefaultDisplayName
} from '../../../../../../shared/agent-accounts/managed-account-display-names'
import {
  accountAliasGroups,
  collapseAccountLogins
} from '../../../../../../shared/agent-accounts/account-aliases'
import type { ClaudeRateLimitAccountsState } from '../../../../../../shared/agent-accounts/managed-account-types'
import {
  AGENT_CHAT_HOST_ACCOUNT,
  AGENT_CHAT_SYSTEM_ACCOUNT
} from '../../../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type ClaudeChatAccountRow = {
  value: string
  label: string
  description?: string
  email?: string
}

/** The chat host's own Claude accounts; WSL accounts never run a native chat. */
export function claudeChatAccountRows(state: ClaudeRateLimitAccountsState): ClaudeChatAccountRow[] {
  const signedIn = state.accounts.filter(
    (account) => account.managedAuthRuntime !== 'wsl' && !account.needsSignIn
  )
  // One row per login: the same login under two ids (each host mints its own) is one account.
  return collapseAccountLogins(signedIn, {
    activeId: state.activeAccountId ?? null,
    organizationOf: (account) => account.organizationUuid,
    isUsable: () => true
  }).accounts.map((account) => ({
    value: account.id,
    label: getAccountDisplayName(account) ?? account.email,
    email: account.email,
    ...(account.organizationName ? { description: account.organizationName } : {})
  }))
}

/** A chat pinned to an id hidden behind its login's row (an alias) shows as that row. */
function shownAs(
  rows: ClaudeChoiceRow[],
  state: ClaudeRateLimitAccountsState,
  value: string
): string {
  if (rows.some((row) => row.value === value)) {
    return value
  }
  const group = accountAliasGroups(
    state.accounts.map((a) => ({ id: a.id, email: a.email, organization: a.organizationUuid }))
  ).find((g) => g.some((m) => m.id === value))
  return group?.map((m) => m.id).find((id) => rows.some((row) => row.value === id)) ?? value
}

export type ClaudeChoiceRow = ClaudeChatAccountRow & {
  /** The account the host uses now: what a chat following the host runs on. */
  isDefault: boolean
}

/**
 * Every account a Claude chat can pin, the host's own login included, and the row the chat's
 * choice shows as: following the host reads as the default account's row.
 * `ownLogin` names the host's own login when it has neither nickname nor email.
 */
export function claudeChoiceRows(
  state: ClaudeRateLimitAccountsState,
  choice: string | undefined,
  ownLogin: string
): { rows: ClaudeChoiceRow[]; value: string } {
  const saved = claudeChatAccountRows(state)
  const systemEmail = state.systemDefaultEmail
  // A saved account signed in to the same login already stands for it.
  const systemMatch = systemEmail ? saved.find((row) => row.email === systemEmail) : undefined
  const defaultValue = state.activeAccountId ?? systemMatch?.value ?? AGENT_CHAT_SYSTEM_ACCOUNT
  const own: ClaudeChoiceRow[] = systemMatch
    ? []
    : [
        {
          value: AGENT_CHAT_SYSTEM_ACCOUNT,
          label: getSystemDefaultDisplayName(state) ?? ownLogin,
          ...(systemEmail ? { email: systemEmail } : {}),
          isDefault: defaultValue === AGENT_CHAT_SYSTEM_ACCOUNT
        }
      ]
  const rows = [...own, ...saved.map((row) => ({ ...row, isDefault: row.value === defaultValue }))]
  const wanted = choice ?? AGENT_CHAT_HOST_ACCOUNT
  const value =
    wanted === AGENT_CHAT_HOST_ACCOUNT
      ? defaultValue
      : wanted === AGENT_CHAT_SYSTEM_ACCOUNT && systemMatch
        ? systemMatch.value
        : wanted
  return { rows, value: shownAs(rows, state, value) }
}

/** The account Codex runs on for the host, as people read it; null when the host can't say. */
export function codexHostAccountLabel(snapshot: ProviderAccountsSnapshot | null): string | null {
  if (!snapshot || snapshot.failedProviders?.includes('codex')) {
    return null
  }
  const { codex } = snapshot
  const active = codex.accounts.find((account) => account.id === codex.activeAccountId)
  return (active ? getAccountDisplayName(active) : getSystemDefaultDisplayName(codex)) ?? null
}

/** The host's provider accounts, or null until they load or when the host can't list them. */
export function useHostProviderAccounts(
  target: RuntimeClientTarget,
  revision = 0
): ProviderAccountsSnapshot | null {
  return useHostProviderAccountsRead(target, revision).snapshot
}

/** `useHostProviderAccounts`, telling a list that failed from one still loading. */
export function useHostProviderAccountsRead(
  target: RuntimeClientTarget,
  revision: number
): { snapshot: ProviderAccountsSnapshot | null; failed: boolean } {
  const targetKey = target.kind === 'local' ? 'local' : target.environmentId
  const [loaded, setLoaded] = useState<{
    targetKey: string
    snapshot: ProviderAccountsSnapshot | null
    failed?: true
  }>({ targetKey, snapshot: null })
  useEffect(() => {
    let current = true
    fetchProviderAccountsSnapshot(target)
      .then((next) => {
        if (current) {
          setLoaded({ targetKey, snapshot: next })
        }
      })
      .catch((error: unknown) => {
        console.warn('[native-chat] Provider accounts unavailable', error)
        if (current) {
          // A failed re-read keeps the list an earlier read brought.
          setLoaded((previous) =>
            previous.targetKey === targetKey && previous.snapshot
              ? previous
              : { targetKey, snapshot: null, failed: true }
          )
        }
      })
    return () => {
      current = false
    }
  }, [target, targetKey, revision])
  return loaded.targetKey === targetKey
    ? { snapshot: loaded.snapshot, failed: loaded.failed === true }
    : { snapshot: null, failed: false }
}

/** The host's Claude accounts, or null until they load or when the host can't list them. */
export function useHostClaudeAccounts(
  target: RuntimeClientTarget
): ClaudeRateLimitAccountsState | null {
  const snapshot = useHostProviderAccounts(target)
  return snapshot && !snapshot.failedProviders?.includes('claude') ? snapshot.claude : null
}
