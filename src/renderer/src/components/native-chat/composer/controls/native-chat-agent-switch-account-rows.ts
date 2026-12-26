// Codex's and Antigravity's account rows: one per account, as Claude's.

import type { Translate } from '@/i18n/use-translate'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { CodexRateLimitAccountsState } from '../../../../../../shared/agent-accounts/managed-account-types'
import {
  accountAliasGroups,
  collapseAccountLogins
} from '../../../../../../shared/agent-accounts/account-aliases'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../../../shared/agent-accounts/host-system-default-usage'
import { AGENT_CHAT_SYSTEM_ACCOUNT } from '../../../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import {
  getAccountDisplayName,
  getSystemDefaultDisplayName
} from '../../../../../../shared/agent-accounts/managed-account-display-names'
import type { SwitchRow, SwitchRowUsage } from './native-chat-agent-switch-rows'

/** A saved Antigravity account as the menu names it; `selected` is the host's selection. */
export type AntigravitySwitchAccount = {
  id: string
  label: string
  selected: boolean
  /** agy's own login, not a saved account: nothing to select on the host. */
  main?: true
}
export const MAIN_AGY_LOGIN_ID = '__agy-main-login__'

type RowContext = {
  /** The agent the chat runs on now, and its own account choice. */
  agent: string
  choice: string | undefined
  usage: RateLimitState | null
  usageOf: (limits: ProviderRateLimits | null) => SwitchRowUsage | undefined
  ownLogin: string
  /** Marks the account in use; null while the agent is only picked. */
  inUse: string | null
  t: Translate
}

function codexReading(
  usage: RateLimitState | null,
  usageId: string,
  live: boolean
): ProviderRateLimits | null {
  if (!usage) {
    return null
  }
  const reading = usage.codex
  if (live) {
    return reading &&
      !reading.usageMetadata?.unverifiableOwner &&
      usage.codexTarget.runtime === 'host'
      ? reading
      : null
  }
  return (
    usage.inactiveCodexAccounts.find((entry) => entry.accountId === usageId)?.rateLimits ?? null
  )
}

/** A choice hidden behind another row of the same login shows as that row. */
function codexShownAs(
  shown: readonly string[],
  codex: CodexRateLimitAccountsState,
  wanted: string
): string {
  if (shown.includes(wanted)) {
    return wanted
  }
  const system = codex.systemDefault?.email?.toLowerCase()
  const isSystemLogin = (id: string): boolean =>
    system !== undefined &&
    codex.accounts.find((account) => account.id === id)?.email.toLowerCase() === system
  if (wanted === AGENT_CHAT_SYSTEM_ACCOUNT) {
    return shown.find(isSystemLogin) ?? wanted
  }
  const group = accountAliasGroups(
    codex.accounts.map(({ id, email, workspaceAccountId }) => ({
      id,
      email,
      organization: workspaceAccountId
    }))
  ).find((aliases) => aliases.some((alias) => alias.id === wanted))
  return (
    group?.find((alias) => shown.includes(alias.id))?.id ??
    (isSystemLogin(wanted) && shown.includes(AGENT_CHAT_SYSTEM_ACCOUNT)
      ? AGENT_CHAT_SYSTEM_ACCOUNT
      : wanted)
  )
}

/** Every Codex account a chat can run on (own login included), or null with nothing to pick between. */
export function codexAccountRows(
  codex: CodexRateLimitAccountsState,
  context: RowContext
): { rows: SwitchRow[]; value: string } | null {
  const hostAccounts = codex.accounts.filter(
    (account) => account.managedHomeRuntime !== 'wsl' && !account.awaitingCredential
  )
  if (hostAccounts.length === 0) {
    return null
  }
  const selected = codex.activeAccountIdsByRuntime?.host ?? codex.activeAccountId
  // One row per login, and the System default's own login is not listed twice.
  const { accounts: saved, hideSystemDefault } = collapseAccountLogins(hostAccounts, {
    activeId: selected ?? null,
    organizationOf: (account) => account.workspaceAccountId,
    isUsable: (account) => !account.awaitingCredential,
    systemEmail: codex.systemDefault?.email
  })
  const hostChoice =
    selected && saved.some((account) => account.id === selected)
      ? selected
      : AGENT_CHAT_SYSTEM_ACCOUNT
  const accounts = [
    ...(hideSystemDefault || codex.systemDefault?.hasAuth === false
      ? []
      : [
          {
            choice: AGENT_CHAT_SYSTEM_ACCOUNT,
            label: getSystemDefaultDisplayName(codex) ?? context.ownLogin,
            detail: codex.systemDefault?.email ?? undefined,
            usageId: HOST_SYSTEM_DEFAULT_USAGE_IDS.codex
          }
        ]),
    ...saved.map((account) => ({
      choice: account.id,
      label: getAccountDisplayName(account) ?? account.email,
      detail: account.email,
      usageId: account.id
    }))
  ]
  const wanted = context.agent === 'codex' ? (context.choice ?? hostChoice) : hostChoice
  const value = `codex:${codexShownAs(
    accounts.map((account) => account.choice),
    codex,
    wanted
  )}`
  const rows = accounts.map((account): SwitchRow => {
    const rowValue = `codex:${account.choice}`
    const isHost = account.choice === hostChoice
    const rowUsage = context.usageOf(codexReading(context.usage, account.usageId, isHost))
    const current = context.agent === 'codex' && rowValue === value
    return {
      value: rowValue,
      agent: 'codex',
      group: 'agent',
      label: account.label,
      ...(current && context.inUse ? { description: context.inUse } : {}),
      ...(account.detail && account.detail !== account.label ? { detail: account.detail } : {}),
      ...(rowUsage ? { usage: rowUsage } : {}),
      ...(isHost ? { isDefault: true } : {}),
      disabled: rowUsage?.spentUntil !== undefined && (!current || context.inUse === null),
      destination: `${structuredAgentLabel('codex')} · ${account.label}`,
      target: {
        agent: 'codex',
        accountChoice: account.choice,
        accountLabel: account.label
      }
    }
  })
  return { rows, value }
}

/** Antigravity's saved accounts. agy holds one login per host, so a pick moves every chat on it. */
export function antigravityAccountRows(
  accounts: readonly AntigravitySwitchAccount[] | undefined,
  context: RowContext
): { rows: SwitchRow[]; value: string } | null {
  if (!accounts || accounts.length < 2) {
    return null
  }
  const selected = accounts.find((account) => account.selected)
  const value = `antigravity:${selected?.id ?? ''}`
  const everyChat = context.t(
    'components.native-chat.agentSwitch.agyEveryChat',
    'Switches all Antigravity chats'
  )
  const rows = accounts.map((account): SwitchRow => {
    const rowValue = `antigravity:${account.id}`
    const current = context.agent === 'antigravity' && rowValue === value
    return {
      value: rowValue,
      agent: 'antigravity',
      group: 'agent',
      label: account.label,
      ...(current
        ? context.inUse
          ? { description: context.inUse }
          : {}
        : account.selected || account.main
          ? {}
          : { description: everyChat }),
      ...(account.selected ? { isDefault: true } : account.main ? {} : { agySelect: account.id }),
      // agy's own login can't be selected back from here.
      disabled: account.main === true && !account.selected,
      destination: `${structuredAgentLabel('antigravity')} · ${account.label}`,
      target: { agent: 'antigravity' }
    }
  })
  return { rows, value }
}
