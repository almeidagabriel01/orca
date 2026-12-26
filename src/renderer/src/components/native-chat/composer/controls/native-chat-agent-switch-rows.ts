import type { Translate } from '@/i18n/use-translate'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { primarySections } from '@/components/status-bar/usage/usage-headline-sections'
import { formatWindowLabel } from '@/components/status-bar/usage/rate-limit-window-localized-label'
import { formatUsagePercentageLabel } from '@/components/status-bar/usage/usage-percentage-label'
import type { ProviderAccountsSnapshot } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import {
  clampUsedPercent,
  type UsagePercentageDisplay
} from '../../../../../../shared/agent-usage/display/usage-percentage-display'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { formatUsageLimitResetClock } from '../../../../../../shared/agent-session/failures/agent-session-usage-limit'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../../../shared/agent-accounts/host-system-default-usage'
import { AGENT_CHAT_SYSTEM_ACCOUNT } from '../../../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import type { AgentSessionAgentSwitchTarget } from '../../../../../../shared/agent-session/conversation-context/agent-session-agent-switch'
import { getSystemDefaultDisplayName } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import { NINE_ROUTER_ACCOUNT_CHOICE } from '../../../../../../shared/nine-router/nine-router-contract'
import { nineRouterSwitchRow } from './native-chat-agent-switch-nine-router'
import { claudeChoiceRows, codexHostAccountLabel } from './host-claude-chat-accounts'
import {
  antigravityAccountRows,
  codexAccountRows,
  type AntigravitySwitchAccount
} from './native-chat-agent-switch-account-rows'

export type SwitchRowUsage = {
  text: string
  /** The window `text` speaks of, and how much of it is used. */
  window: string
  usedPercent: number
  /** A spent window in a few words, "back 6:20 PM"; it stands where the percent would. */
  limit?: string
  /** Spent until this reset, which is still ahead; the row can't take the chat until then. */
  spentUntil?: number
}

export type SwitchRow = {
  value: string
  agent: string
  /** Claude's accounts, then everything else. */
  group: 'claude' | 'agent'
  /** 9router's row, set apart from Claude's accounts. */
  nineRouter?: true
  label: string
  description?: string
  /** What sets the account apart from one of the same name. */
  detail?: string
  /** The account the host uses now, badged "default". */
  isDefault?: boolean
  usage?: SwitchRowUsage
  disabled: boolean
  /** How the stop-and-switch confirmation names the destination. */
  destination: string
  target: AgentSessionAgentSwitchTarget
  /** Antigravity: the saved account to select on the host first, which every agy chat follows. */
  agySelect?: string
}

export type AccountMenuModel = {
  rows: SwitchRow[]
  /** The row of the chat's saved choice. */
  value: string
  /** The account the composer pill names; null while nothing names it. */
  currentLabel: string | null
}

type ModelInput = {
  /** The agent whose accounts are listed. */
  agent: string
  /** The agent is only picked for the next message, so no row is in use yet. */
  pending?: boolean
  choice: string | undefined
  accounts: ProviderAccountsSnapshot | null
  usage: RateLimitState | null
  display: UsagePercentageDisplay
  now: number
  /** The interface's Intl locale, so reset times read like the rest of the UI (22:35 in pt-BR). */
  locale: string
  t: Translate
  /** What other agents' host accounts are called (Antigravity, OpenCode, Devin), where known. */
  accountLabels?: Partial<Record<string, string>>
  /** The host's saved Antigravity accounts, when its chats run on agy's login. */
  antigravityAccounts?: readonly AntigravitySwitchAccount[]
}

const WEEK_MINUTES = 7 * 24 * 60

const joinedParts = (...parts: (string | null | undefined)[]): string =>
  parts.filter((part): part is string => Boolean(part)).join(' · ')

const agentRowValue = (agent: string): string => `agent:${agent}`
const accountRowValue = (choice: string): string => `claude:${choice}`

/** One account's tightest live window as "5h · 36% left", or when a spent window resets. */
export function switchRowUsage(
  limits: ProviderRateLimits | null | undefined,
  display: UsagePercentageDisplay,
  now: number,
  locale: string,
  t: Translate
): SwitchRowUsage | undefined {
  // A window whose reset has passed holds a stale reading.
  const live = limits
    ? primarySections(limits, t).filter(
        (section) => section.window.resetsAt === null || section.window.resetsAt > now
      )
    : []
  if (live.length === 0) {
    return undefined
  }
  // Spelled out: the app's short week label reads as another word in some languages (pt "sem").
  const windowName = ({ window }: (typeof live)[number]): string =>
    window.windowMinutes === WEEK_MINUTES
      ? t('components.native-chat.agentSwitch.windowWeek', 'week')
      : formatWindowLabel(window.windowMinutes)
  const spent = live.filter((section) => clampUsedPercent(section.window.usedPercent) >= 100)
  if (spent.length > 0) {
    // The one that holds the account longest; without a reset time nothing says when it ends.
    const last = spent.reduce((current, candidate) =>
      (candidate.window.resetsAt ?? Infinity) > (current.window.resetsAt ?? Infinity)
        ? candidate
        : current
    )
    const until = last.window.resetsAt
    const reading = { window: windowName(last), usedPercent: 100 }
    if (until === null) {
      const text = t('components.native-chat.agentSwitch.limitReached', 'Limit reached')
      return { ...reading, text, limit: text }
    }
    const time = formatUsageLimitResetClock(until, now, locale).replace(/\s/g, '\u00a0')
    return {
      ...reading,
      text: t('components.native-chat.agentSwitch.limitedUntil', 'Limited until {{time}}', {
        time
      }),
      limit: t('components.native-chat.agentSwitch.backAt', 'back {{time}}', { time }),
      spentUntil: until
    }
  }
  const tightest = live.reduce((current, candidate) =>
    clampUsedPercent(candidate.window.usedPercent) > clampUsedPercent(current.window.usedPercent)
      ? candidate
      : current
  )
  const { usedPercent } = tightest.window
  const window = windowName(tightest)
  return {
    window,
    usedPercent,
    text: t('components.native-chat.agentSwitch.usageWindow', '{{window}} · {{usage}}', {
      window,
      usage: formatUsagePercentageLabel(usedPercent, display, t)
    })
  }
}

/** The host's reading for one Claude usage key: live for the account it reads, else its last. */
function claudeLimits(
  usage: RateLimitState | null,
  usageId: string,
  hostUsageId: string
): ProviderRateLimits | null {
  const live = usage?.claude
  if (!usage || live?.usageMetadata?.unverifiableOwner) {
    return null
  }
  const reading = live?.usageMetadata?.readingAccount
  // Older hosts don't name the reading's account; it is then the host's selection.
  const liveId = reading
    ? reading.runtime === 'host'
      ? reading.accountId
      : null
    : usage.claudeTarget.runtime === 'host'
      ? hostUsageId
      : null
  if (live && liveId === usageId) {
    return live
  }
  return (
    usage.inactiveClaudeAccounts.find((entry) => entry.accountId === usageId)?.rateLimits ?? null
  )
}

function codexLimits(usage: RateLimitState | null): ProviderRateLimits | null {
  const live = usage?.codex
  return live && !live.usageMetadata?.unverifiableOwner && usage?.codexTarget.runtime === 'host'
    ? live
    : null
}

/** The agent's accounts, each login once; Claude also lists 9router. */
export function accountMenuModel(input: ModelInput): AccountMenuModel {
  const { agent, choice, usage, display, now, locale, t } = input
  const usageOf = (limits: ProviderRateLimits | null): SwitchRowUsage | undefined =>
    switchRowUsage(limits, display, now, locale, t)
  const claudeName = structuredAgentLabel('claude')
  const named = (name: string, account: string): string => `${name} · ${account}`
  const hostAccount = t('components.native-chat.agentSwitch.hostAccount', 'Host account')
  const ownLogin = t('accounts.ownLogin', "This computer's login")

  const claude =
    input.accounts && !input.accounts.failedProviders?.includes('claude')
      ? input.accounts.claude
      : null
  const resolved = claude ? claudeChoiceRows(claude, choice, ownLogin) : null
  // Only the own login: the chat has nothing to pick between, so it shows as the agent.
  const concrete = resolved && resolved.rows.some((row) => row.value !== AGENT_CHAT_SYSTEM_ACCOUNT)
  // A chat pinned to a removed account must not read as running on the own login.
  const strayPin =
    resolved && !resolved.rows.some((row) => row.value === resolved.value) && !concrete
  const hostUsageId = claude?.activeAccountId ?? HOST_SYSTEM_DEFAULT_USAGE_IDS.claude
  const nineRouterValue = accountRowValue(NINE_ROUTER_ACCOUNT_CHOICE)
  const onNineRouter = agent === 'claude' && choice === NINE_ROUTER_ACCOUNT_CHOICE
  const value =
    agent !== 'claude'
      ? agentRowValue(agent)
      : onNineRouter
        ? nineRouterValue
        : resolved && (concrete || strayPin)
          ? accountRowValue(resolved.value)
          : agentRowValue('claude')
  const ownLoginChoice = input.pending ? { accountChoice: AGENT_CHAT_SYSTEM_ACCOUNT } : {}
  const inUse = input.pending ? null : t('components.native-chat.agentSwitch.inUse', 'In use')
  const blocked = (rowValue: string, rowUsage: SwitchRowUsage | undefined): boolean =>
    rowUsage?.spentUntil !== undefined && (input.pending === true || rowValue !== value)

  const ownName = (claude && getSystemDefaultDisplayName(claude)) ?? ownLogin
  const claudeRows: SwitchRow[] =
    agent !== 'claude'
      ? []
      : !resolved || !concrete
        ? [
            {
              value: agentRowValue('claude'),
              agent: 'claude',
              group: 'claude',
              label: claude ? ownName : hostAccount,
              ...(claude ? { isDefault: true } : {}),
              disabled: input.pending === true && !claude,
              destination: claudeName,
              // Loaded with no saved account: its own login, said outright so it can replace 9router.
              target: { agent: 'claude', ...(claude ? ownLoginChoice : {}) }
            }
          ]
        : resolved.rows.map((row): SwitchRow => {
            const rowValue = accountRowValue(row.value)
            const usageId =
              row.value === AGENT_CHAT_SYSTEM_ACCOUNT
                ? HOST_SYSTEM_DEFAULT_USAGE_IDS.claude
                : row.value
            const rowUsage = usageOf(claudeLimits(usage, usageId, hostUsageId))
            const description = joinedParts(rowValue === value ? inUse : null, row.description)
            return {
              value: rowValue,
              agent: 'claude',
              group: 'claude',
              label: row.label,
              ...(description ? { description } : {}),
              ...(row.description ? { detail: row.description } : {}),
              ...(rowUsage ? { usage: rowUsage } : {}),
              ...(row.isDefault ? { isDefault: true } : {}),
              disabled: blocked(rowValue, rowUsage),
              destination: named(claudeName, row.label),
              target: { agent: 'claude', accountChoice: row.value }
            }
          })
  const nineRouterRow = agent === 'claude' ? [nineRouterSwitchRow(onNineRouter, inUse)] : []

  const codexAccount = codexHostAccountLabel(input.accounts)
  const context = { agent, choice, usage, usageOf, ownLogin, inUse, t }
  const section =
    agent === 'codex' && input.accounts && !input.accounts.failedProviders?.includes('codex')
      ? codexAccountRows(input.accounts.codex, context)
      : agent === 'antigravity'
        ? antigravityAccountRows(input.antigravityAccounts, context)
        : null
  if (section) {
    return {
      ...section,
      currentLabel: section.rows.find((row) => row.value === section.value)?.label ?? null
    }
  }
  if (agent === 'claude') {
    const rows = [...claudeRows, ...nineRouterRow]
    const current = rows.find((row) => row.value === value)
    return { rows, value, currentLabel: (claude || onNineRouter) && current ? current.label : null }
  }
  // Codex without saved accounts, or an agent on the host's one account.
  const account = agent === 'codex' ? codexAccount : (input.accountLabels?.[agent] ?? null)
  const rowUsage = agent === 'codex' ? usageOf(codexLimits(usage)) : undefined
  return {
    rows: [
      {
        value,
        agent,
        group: 'agent',
        label: account ?? hostAccount,
        ...(inUse ? { description: inUse } : {}),
        ...(rowUsage ? { usage: rowUsage } : {}),
        ...(account ? { isDefault: true } : {}),
        disabled: false,
        destination: account
          ? named(structuredAgentLabel(agent), account)
          : structuredAgentLabel(agent),
        target: { agent }
      }
    ],
    value,
    currentLabel: account
  }
}
