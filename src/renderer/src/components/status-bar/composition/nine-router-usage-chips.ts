import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type {
  NineRouterAccount,
  NineRouterAccountWindow
} from '../../../../../shared/nine-router/nine-router-contract'
import { NINE_ROUTER_LABEL } from '../../../../../shared/nine-router/nine-router-contract'
import type { Translate } from '@/i18n/use-translate'
import type { NineRouterReading } from '../usage/use-nine-router-usage'
import type { UsageRowChip } from './status-bar-usage-chips'

const SESSION_MINUTES = 300
const WEEKLY_MINUTES = 10_080
const SHORT_PREFIX = '9r·'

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

/** A 9router account as the reading the status bar already knows how to draw. */
export function nineRouterAccountReading(
  account: NineRouterAccount,
  provider: 'claude' | 'codex',
  readAt: number
): ProviderRateLimits {
  const session = toWindow(account.window5h, SESSION_MINUTES)
  const weekly = toWindow(account.window7d, WEEKLY_MINUTES)
  return {
    provider,
    session,
    weekly,
    updatedAt: readAt,
    error: null,
    // Why: an account without windows (Codex today) reads as "--", never as a made-up 0%.
    status: session || weekly ? 'ok' : 'unavailable'
  }
}

/**
 * One chip per Claude or Codex account of the 9router, built like the account chips beside them
 * (same bars, colors and collapsing). Other providers carry no windows to draw.
 */
export function buildNineRouterUsageChips(
  reading: NineRouterReading | null,
  describe: (account: NineRouterAccount, ceiling: number | null) => string
): UsageRowChip[] {
  if (!reading?.usage.reachable) {
    return []
  }
  return reading.usage.accounts.flatMap((account): UsageRowChip[] => {
    if (account.provider !== 'claude' && account.provider !== 'codex') {
      return []
    }
    return [
      {
        id: `9router:${account.id}`,
        p: nineRouterAccountReading(account, account.provider, reading.readAt),
        accountLabel: `${SHORT_PREFIX}${account.label}`,
        selected: false,
        // Why: a key no agent session carries, so no session ring lands on a 9router chip.
        accountKey: `9router:${account.id}`,
        note: describe(account, account.maxUtilization ?? reading.usage.maxUtilization)
      }
    ]
  })
}

/** The tooltip line of a 9router chip: where it comes from, its status, agents and ceiling. */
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
    NINE_ROUTER_LABEL,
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
