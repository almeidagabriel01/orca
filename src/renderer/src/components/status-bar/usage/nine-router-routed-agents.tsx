import React from 'react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatCompactDuration } from '#shared/agent-status/presentation/agent-row-decay-state'
import {
  NINE_ROUTER_LABEL,
  type NineRouterStatusAccount
} from '#shared/nine-router/nine-router-contract'
import type { UsageAgentSession } from './usage-account-sessions'
import { formatNineRouterReset } from './NineRouterAccountsCard'
import { getProviderDisplayName } from '#shared/agent-usage/display/usage-provider-windows'

/** The Orca chat or terminal behind a routed agent, when this window knows it. */
export function routedSession(
  sessions: readonly UsageAgentSession[],
  sessionId: string
): UsageAgentSession | undefined {
  return sessions.find((session) => session.providerSessionId === sessionId)
}

export function NineRouterTag(): React.JSX.Element {
  return (
    <span
      data-nine-router-tag=""
      className="shrink-0 rounded border border-border px-1 text-[10px] leading-4 text-muted-foreground"
    >
      {NINE_ROUTER_LABEL}
    </span>
  )
}

function percent(value: number | null): string {
  return value === null ? '—' : `${Math.round(value)}%`
}

/** One provider's 9router accounts, each with its use and the agents running on it. */
export function NineRouterRoutedAgents({
  accounts,
  sessions,
  now,
  onOpen,
  stateMark
}: {
  accounts: readonly NineRouterStatusAccount[]
  sessions: readonly UsageAgentSession[]
  now: number
  onOpen: (session: UsageAgentSession) => void
  stateMark: (state: UsageAgentSession['state']) => React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  // Why named only when mixed: an item also holds the providers the bar has no item for.
  const mixed = new Set(accounts.map((account) => account.provider)).size > 1
  const window = (used: number | null, resetAt: string | null): string => {
    const reset = formatNineRouterReset(resetAt, now, locale)
    return reset ? `${percent(used)} ↻ ${reset}` : percent(used)
  }
  return (
    <>
      {accounts.map((account) => (
        <div key={account.id} data-nine-router-account="">
          <div className="flex items-baseline gap-2 px-3 pb-0.5 pt-2 text-[11px] text-muted-foreground">
            <span className="min-w-0 truncate font-medium text-foreground">{account.name}</span>
            {mixed ? (
              <span className="shrink-0">
                {account.provider === 'github'
                  ? 'GitHub'
                  : getProviderDisplayName(account.provider)}
              </span>
            ) : null}
            {account.active ? null : (
              <span className="shrink-0">
                {t('components.status-bar.usage.nineRouter.off', 'off')}
              </span>
            )}
            <span className="ml-auto shrink-0 tabular-nums">
              {t('components.status-bar.usage.nineRouter.windows', '5h {{short}} · 7d {{long}}', {
                short: window(account.usage5h, account.resets5h),
                long: window(account.usage7d, account.resets7d)
              })}
            </span>
          </div>
          {account.agents.length === 0 ? (
            <div className="px-7 pb-1 text-[11px] text-muted-foreground">
              {t('components.status-bar.usage.nineRouter.noAgents', 'No agents right now')}
            </div>
          ) : null}
          {account.agents.map((agent, index) => {
            const session = routedSession(sessions, agent.sessionId)
            return (
              <DropdownMenuItem
                // Why the index: subagents share their session's id.
                key={`${agent.sessionId}:${index}`}
                data-nine-router-agent=""
                // An agent outside Orca has nothing to open; it stays as readable as the rest.
                disabled={!session}
                className="data-[disabled]:opacity-100"
                onSelect={() => session && onOpen(session)}
              >
                <span className="flex w-3 shrink-0 justify-center self-start pt-0.5">
                  {session ? stateMark(session.state) : null}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-xs text-foreground">
                      {session
                        ? session.title ||
                          t('components.status-bar.usage.sessions.untitled', 'Untitled chat')
                        : t('components.status-bar.usage.nineRouter.outside', 'Agent outside Orca')}
                    </span>
                    <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                      {formatCompactDuration(Math.max(0, now - Date.parse(agent.since)))}
                    </span>
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className="min-w-0 truncate">
                      {[agent.model, agent.effort].filter(Boolean).join(' · ')}
                    </span>
                    <NineRouterTag />
                  </span>
                </span>
              </DropdownMenuItem>
            )
          })}
        </div>
      ))}
    </>
  )
}
