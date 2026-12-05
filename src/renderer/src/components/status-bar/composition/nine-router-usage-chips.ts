import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { matchNineRouterAccounts } from '../../../../../shared/nine-router/nine-router-account-match'
import { nineRouterAccountAliasKey } from '../../../../../shared/nine-router/nine-router-settings'
import type {
  NineRouterAccount,
  NineRouterAccountWindow
} from '../../../../../shared/nine-router/nine-router-contract'
import type { Translate } from '@/i18n/use-translate'
import type { NineRouterReading } from '../usage/use-nine-router-usage'
import type { UsageRowChip } from './status-bar-usage-chips'

const SESSION_MINUTES = 300
const WEEKLY_MINUTES = 10_080

function toWindow(
  window: NineRouterAccountWindow | null,
  windowMinutes: number
): RateLimitWindow | null {
  if (!window) {
    return null
  }
  const resetsAt = window.resetAt ? Date.parse(window.resetAt) : Number.NaN
  return {
    usedPercent: window.usedPercent,
    windowMinutes,
    resetsAt: Number.isNaN(resetsAt) ? null : resetsAt,
    resetDescription: null
  }
}

/**
 * A native reading with the 9router's 5h and weekly numbers laid over it. A window the 9router
 * does not carry keeps the native one, so nothing is blanked; null when it carries neither.
 */
export function withNineRouterWindows(
  native: ProviderRateLimits,
  account: NineRouterAccount,
  readAt: number
): ProviderRateLimits | null {
  const session = toWindow(account.window5h, SESSION_MINUTES)
  const weekly = toWindow(account.window7d, WEEKLY_MINUTES)
  if (!session && !weekly) {
    return null
  }
  return {
    ...native,
    session: session ?? native.session,
    weekly: weekly ?? native.weekly,
    updatedAt: readAt,
    error: null,
    status: 'ok'
  }
}

/** The tooltip line a chip gets from the 9router: its source, status, agents and ceiling. */
export function describeNineRouterAccount(
  account: NineRouterAccount,
  ceiling: number | null,
  t: Translate
): string {
  const status = {
    ok: t('auto.components.status.bar.NineRouterAccountsCard.ok', 'ok'),
    evitado: t('auto.components.status.bar.NineRouterAccountsCard.avoided', 'avoided'),
    limitado: t('auto.components.status.bar.NineRouterAccountsCard.limited', 'limited')
  }[account.status]
  return [
    t('auto.components.status.bar.NineRouterUsageChip.source', 'source: 9router'),
    status,
    t('auto.components.status.bar.NineRouterUsageChip.agentsActive', '{{total}} active agents', {
      total: account.activeAgents
    }),
    ceiling === null
      ? null
      : t('auto.components.status.bar.NineRouterUsageChip.ceiling', 'ceiling {{percent}}%', {
          percent: ceiling
        })
  ]
    .filter(Boolean)
    .join(' · ')
}

/**
 * The existing Claude and Codex chips, their usage taken from the 9router when it serves that
 * account (see matchNineRouterAccounts) and left native otherwise: unreachable, off, no match, or
 * no windows. No chip is added; the 9router adds only a tooltip line.
 */
export function applyNineRouterReadings(
  chips: readonly UsageRowChip[],
  reading: NineRouterReading | null,
  enabled: boolean,
  describe: (account: NineRouterAccount, ceiling: number | null) => string,
  aliases?: Readonly<Record<string, string>>
): UsageRowChip[] {
  if (!enabled || !reading?.usage.reachable || reading.usage.accounts.length === 0) {
    return [...chips]
  }
  const { accounts, maxUtilization } = reading.usage
  const matches = matchNineRouterAccounts(
    chips.flatMap((chip) =>
      chip.p.provider === 'claude' || chip.p.provider === 'codex'
        ? [
            {
              key: chip.id,
              provider: chip.p.provider,
              label: chip.matchLabel ?? chip.accountLabel,
              ...(chip.accountKey
                ? { aliasKey: nineRouterAccountAliasKey(chip.p.provider, chip.accountKey) }
                : {})
            }
          ]
        : []
    ),
    accounts,
    aliases
  )
  return chips.map((chip) => {
    const account = matches.get(chip.id)
    const p = account ? withNineRouterWindows(chip.p, account, reading.readAt) : null
    return account && p
      ? { ...chip, p, note: describe(account, account.maxUtilization ?? maxUtilization) }
      : chip
  })
}
