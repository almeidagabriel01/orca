import type { SupersededRunCheck } from '../recovery/superseded-scheduled-automation-sessions'
import type { AgentSessionAccountHome } from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '#shared/agent-session/lifecycle/agent-session-record'
import type { ExecutionHostId } from '#shared/execution-host/execution-host'
import type { UsageLimitAccountScope } from '../recovery/structured-agent-session-usage-limit-account-scope'
import type {
  UsageLimitAccountLabel,
  UsageLimitAccountSwitching
} from '../recovery/structured-agent-session-usage-limit-account-types'

export type StructuredAgentSessionUsageLimitAutoContinue = UsageLimitAccountSwitching & {
  isEnabled: (provider?: string) => boolean
  isAccountSwitchingEnabled?: () => boolean
  subscribe: (changed: () => void) => () => void
  isWorkspaceAsleep: (id: string, host?: ExecutionHostId, awake?: boolean) => boolean
  /** The hold scope of a launch at `home` and its polled usage; undefined when it can't hold. */
  accountUsage?: (
    provider: AgentSessionRecord['provider'],
    home: AgentSessionAccountHome
  ) => Promise<UsageLimitAccountScope | undefined>
  /** Synchronous witness of every source `accountUsage` reads; an attribution holds while it does. */
  accountWitness?: (provider: AgentSessionRecord['provider']) => string
  /** The saved account a start of this chat would launch on now, where one home holds several
   *  (agy's); undefined when its agent names none. */
  launchAccountId?: (record: AgentSessionRecord) => string | undefined
  /** Normalizes a persisted hit account ID (e.g. a prior-boot direct login) before attribution. */
  normalizeHitAccountId?: (provider: AgentSessionRecord['provider'], accountId: string) => string
  /** Fallback hit identity for a pre-fix cut whose launch recorded no `accountId`. */
  legacyHitAccountId?: (
    record: AgentSessionRecord,
    home: AgentSessionAccountHome
  ) => string | undefined
  /** A saved account's name for the person, as the row shows it. */
  accountLabel?: (
    provider: AgentSessionRecord['provider'],
    accountId: string
  ) => UsageLimitAccountLabel | undefined
  /** Called when the provider's selected saved account changed; returns the unsubscribe. */
  subscribeAccounts?: (changed: () => void) => () => void
  /** Called when the set of providers with an open usage-limited chat changes. */
  setUsageLimitedProviders?: (providers: ReadonlySet<AgentSessionRecord['provider']>) => void
  /** Earliest reset among other cooling-down accounts when switching is on. */
  earliestSwitchResetAt?: (r: AgentSessionRecord, now: number, at?: number) => number | undefined
  /** Whether automatic account switching is currently enabled on this host. */
  isAutomaticAccountSwitchingOn?: (provider?: string) => boolean
  /** Lowers a provider's switch floor if needed so the user's explicit switch pick covers this cut. */
  allowSwitchForCut?: (provider: string | undefined, turnEndedAt?: number) => void
  /** True when a chat belongs to a scheduled automation run already replaced by a newer run. */
  isSupersededRun?: SupersededRunCheck
}
