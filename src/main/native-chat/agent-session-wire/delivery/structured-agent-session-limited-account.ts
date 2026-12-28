// Which account picks name the account a usage limit stopped: `host` and a saved id can be one.

import { demandReadingShowsRoom } from '#shared/agent-accounts/next-account-in-order'
import {
  AGENT_CHAT_HOST_ACCOUNT,
  agentSwitchesChatAccount
} from '#shared/agent-launch/accounts/agent-chat-account-choice'
import type { AgentSessionAccountHome } from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '#shared/agent-session/lifecycle/agent-session-record'
import { targetMovesAccount } from '#shared/agent-session/lifecycle/provider-switch/agent-session-shown-account'
import type { StructuredAgentSessionTargetSelection } from '#shared/agent-session/requests/structured-agent-session-send-mutation'
import { NINE_ROUTER_ACCOUNT_CHOICE } from '#shared/nine-router/nine-router-contract'
import type { AgentSessionTurnContext } from '../operations/structured-agent-session-turns'
import type { StructuredAgentSessionHostDeps } from '../host/structured-agent-session-host-types'
import { activeUsageLimitCut } from '../recovery/structured-agent-session-usage-limit-disposition'
import {
  sameAccountHome,
  usageLimitCutLaunch
} from '../recovery/structured-agent-session-usage-limit-relaunch'

export type LimitedAccountHost = {
  deps: Pick<
    StructuredAgentSessionHostDeps,
    'launchAccountHome' | 'launchAccountChoice' | 'usageLimitAutoContinue'
  >
  now: () => number
}

type Journal = AgentSessionTurnContext['journal']
/** 9router shares the System default's folder but not its quota. */
type Account = { home: AgentSessionAccountHome; nineRouter: boolean }
/** The chat's last limit; without an account, that limit already let the chat send again. */
type LastLimit = { turnItemId: string; account?: Account; endedAt: number; until: number }

// ponytail: in memory, so a restart forgets it; the account's own usage reading still decides then.
const lastLimits = new WeakMap<Journal, LastLimit>()

/** This limit let the chat send again, so it no longer holds its account's messages. */
export function freeLimitedAccount(journal: Journal, turnItemId: string): void {
  lastLimits.set(journal, { turnItemId, endedAt: 0, until: 0 })
}

const sameAccount = (left: Account, right: Account) =>
  left.nineRouter === right.nineRouter && sameAccountHome(left.home, right.home)

/** The choices among `targets` that would move the chat to the account its usage limit stopped,
 *  also once the chat has left that account, until the limit's reset or its quota is back. */
export async function limitedAccountPicks(
  { deps, now }: LimitedAccountHost,
  record: AgentSessionRecord | null,
  journal: Journal,
  targets: readonly (StructuredAgentSessionTargetSelection | undefined)[]
): Promise<ReadonlySet<string>> {
  const limited = new Set<string>()
  const choices = new Set(
    targets.flatMap((target) =>
      target?.accountChoice && targetMovesAccount(record, target) ? [target.accountChoice] : []
    )
  )
  const { launchAccountHome } = deps
  if (
    !record ||
    !launchAccountHome ||
    (choices.size === 0 && !lastLimits.get(journal)?.account) ||
    record.location.wslDistro !== null ||
    !agentSwitchesChatAccount(record.provider)
  ) {
    return limited
  }
  /** Undefined when that account can't run here; a null read keeps the chat's own home. */
  const accountOf = async (accountChoice: string | undefined): Promise<Account | undefined> => {
    const chat = { ...record, accountChoice }
    const choice = deps.launchAccountChoice?.(chat) ?? accountChoice
    try {
      const home = (await launchAccountHome(chat, 'identity')) ?? record.accountHome
      return { home, nineRouter: choice === NINE_ROUTER_ACCOUNT_CHOICE }
    } catch {
      return undefined
    }
  }
  const quotaBack = async ({ home, nineRouter }: Account, since: number): Promise<boolean> => {
    if ((await journal.reads.newestTurn())?.outcome === 'success') {
      const current = await accountOf(record.accountChoice)
      if (current && sameAccount(current, { home, nineRouter })) {
        return true
      }
    }
    const usage = nineRouter
      ? undefined
      : await deps.usageLimitAutoContinue
          ?.accountUsage?.(record.provider, home)
          .catch(() => undefined)
    const reading = usage?.account?.read()
    // Every window counts: the limit doesn't say which model's quota ran out.
    const demand = {
      provider: record.provider === 'claude' ? 'claude' : 'codex',
      scope: 'all'
    } as const
    return Boolean(
      reading && reading.updatedAt > since && demandReadingShowsRoom(reading, demand, now())
    )
  }

  const cut = activeUsageLimitCut(record, await journal.reads.usageLimitCut())
  const last = lastLimits.get(journal)
  let account: Account | undefined
  if (cut) {
    const current = await accountOf(record.accountChoice)
    const { home } = usageLimitCutLaunch(record, cut.fence, cut.launchAccount)
    account = current && (home ? { ...current, home } : current)
    if (last?.turnItemId === cut.turnItemId) {
      if (!last.account) {
        return limited
      }
      // The chat may have picked another account since.
      account = last.account
    }
    if (account && cut.resetsAt !== undefined) {
      const { turnItemId, resetsAt: until, turnEndedAt: endedAt = 0 } = cut
      lastLimits.set(journal, { turnItemId, account, endedAt, until })
    }
  } else if (last?.account) {
    if (now() >= last.until || (await quotaBack(last.account, last.endedAt))) {
      freeLimitedAccount(journal, last.turnItemId)
      return limited
    }
    account = last.account
  }
  if (!account) {
    return limited
  }
  for (const choice of choices) {
    const target = await accountOf(choice === AGENT_CHAT_HOST_ACCOUNT ? undefined : choice)
    if (target && sameAccount(target, account)) {
      limited.add(choice)
    }
  }
  return limited
}
