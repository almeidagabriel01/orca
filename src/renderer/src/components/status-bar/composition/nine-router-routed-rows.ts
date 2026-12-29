import type {
  NineRouterAccountWindow,
  NineRouterStatusAccount
} from '#shared/nine-router/nine-router-contract'
import { matchNineRouterAccounts } from '#shared/nine-router/nine-router-account-match'
import { nineRouterAccountAliasKey } from '#shared/nine-router/nine-router-settings'
import type { UsageAgentSession } from '../usage/usage-account-sessions'
import type { UsageRowChip } from './status-bar-usage-chips'
import type { NineRouterReading } from '../usage/use-nine-router-usage'

/** The bar item that shows a 9router provider's accounts. */
const barProvider = (provider: NineRouterStatusAccount['provider']): string =>
  provider === 'github' ? 'copilot' : provider

const usedWindow = (used: number | null, resetAt: string | null): NineRouterAccountWindow | null =>
  used === null ? null : { usedPercent: used, resetAt }

/** Accounts no item shows, as the summary item reads them: for a host this window reads no summary of. */
export function readingOfUnlisted(accounts: readonly NineRouterStatusAccount[]): NineRouterReading {
  return {
    readAt: Date.now(),
    usage: {
      reachable: true,
      providers: [],
      maxUtilization: null,
      accounts: accounts.map((account) => ({
        id: account.id,
        provider: account.provider,
        label: account.name,
        window5h: usedWindow(account.usage5h, account.resets5h),
        window7d: usedWindow(account.usage7d, account.resets7d),
        activeAgents: account.agents.length,
        status: 'ok'
      }))
    }
  }
}

/** The 9router accounts inside one chip: the ones carrying its name, and on the selected chip also
 *  the ones no chip is named after. The first chip also takes the providers the bar has no item for,
 *  so the 9router never adds an item of its own. */
export function routedAccountsForChip(
  chip: UsageRowChip,
  chips: readonly UsageRowChip[],
  accounts: readonly NineRouterStatusAccount[],
  aliases?: Readonly<Record<string, string>>
): NineRouterStatusAccount[] {
  const providers = new Set<string>(chips.map((other) => other.p.provider))
  const homeless =
    chips[0]?.id === chip.id
      ? accounts.filter((account) => !providers.has(barProvider(account.provider)))
      : []
  const mine = accounts.filter((account) => barProvider(account.provider) === chip.p.provider)
  const siblings = chips.filter((other) => other.p.provider === chip.p.provider)
  if (!siblings.some((other) => other.id === chip.id)) {
    return []
  }
  if (siblings.length < 2) {
    return [...mine, ...homeless]
  }
  const matches = matchNineRouterAccounts(
    siblings.flatMap((other) =>
      other.p.provider === 'claude' || other.p.provider === 'codex'
        ? [
            {
              key: other.id,
              provider: other.p.provider,
              label: other.matchLabel ?? other.accountLabel,
              ...(other.accountKey
                ? { aliasKey: nineRouterAccountAliasKey(other.p.provider, other.accountKey) }
                : {})
            }
          ]
        : []
    ),
    mine.map((account) => ({
      id: account.id,
      provider: account.provider,
      label: account.name
    })),
    aliases
  )
  const named = new Set([...matches.values()].map((account) => account.id))
  const fallback = siblings.find((other) => other.selected) ?? siblings[0]
  return [
    ...mine.filter((account) =>
      named.has(account.id) ? matches.get(chip.id)?.id === account.id : fallback?.id === chip.id
    ),
    ...homeless
  ]
}

/** A chip's agents once the 9router says who runs where: its own, minus those routed elsewhere,
 *  plus those running on its routed accounts. */
export function chipAgentSessions(
  own: readonly UsageAgentSession[],
  everySession: readonly UsageAgentSession[],
  all: readonly NineRouterStatusAccount[],
  routed: readonly NineRouterStatusAccount[]
): UsageAgentSession[] {
  const ids = (accounts: readonly NineRouterStatusAccount[]): Set<string> =>
    new Set(accounts.flatMap((account) => account.agents.map((agent) => agent.sessionId)))
  const anywhere = ids(all)
  const here = ids(routed)
  return [
    ...own.filter(
      (session) => !session.providerSessionId || !anywhere.has(session.providerSessionId)
    ),
    ...everySession.filter(
      (session) => session.providerSessionId && here.has(session.providerSessionId)
    )
  ]
}
