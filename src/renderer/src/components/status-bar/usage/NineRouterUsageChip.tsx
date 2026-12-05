import React, { useEffect, useState } from 'react'
import {
  NINE_ROUTER_ACCOUNT_CHOICE,
  NINE_ROUTER_LABEL,
  NINE_ROUTER_UNREACHABLE,
  type NineRouterUsage
} from '../../../../../shared/nine-router/nine-router-contract'
import { useAppStore } from '@/store'
import { resolveNineRouterRefreshMs } from '../../../../../shared/nine-router/nine-router-settings'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { useNow } from '@/lib/window-activity/use-now'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { NineRouterAccountsCard, worstNineRouterStatus } from './NineRouterAccountsCard'
import { TONE } from './usage-pace-caption'
import type { UsageAgentSession } from './usage-account-sessions'

const compact = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1
})

/** Pure view: per-provider use (and quota when 9router reports one), or a clear offline state. */
export function NineRouterUsageView({
  usage
}: {
  usage: NineRouterUsage | null
}): React.JSX.Element {
  const t = useTranslate()
  const offline = usage !== null && !usage.reachable
  if (usage !== null && usage.reachable && usage.accounts.length > 0) {
    return <NineRouterAccountsChip usage={usage} />
  }
  const parts =
    usage?.providers.map((p) => {
      const amount =
        p.limit === null
          ? compact.format(p.used)
          : `${compact.format(p.used)}/${compact.format(p.limit)}`
      return `${p.name} ${amount}${p.resetsAt ? ` (${t('auto.components.status.bar.NineRouterUsageChip.limited', 'limited')})` : ''}`
    }) ?? []
  const label = offline
    ? t('auto.components.status.bar.NineRouterUsageChip.unreachable', 'unreachable')
    : usage === null
      ? '…'
      : parts.join(' · ') ||
        t('auto.components.status.bar.NineRouterUsageChip.idle', 'no usage today')
  return (
    <span
      data-nine-router-usage=""
      title={
        offline
          ? t(
              'auto.components.status.bar.NineRouterUsageChip.offlineTitle',
              '9router is unreachable'
            )
          : parts.join('\n')
      }
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded px-1 py-0.5',
        offline ? 'text-destructive' : 'text-muted-foreground'
      )}
    >
      <span className="font-medium text-foreground">{NINE_ROUTER_LABEL}</span>
      <span>{label}</span>
    </span>
  )
}

const WORST_CLASS = {
  ok: '',
  evitado: TONE.amber,
  limitado: TONE.red
} as const

/** Compact summary on the bar; the per-account detail opens on hover. */
export function NineRouterAccountsChip({
  usage,
  open
}: {
  usage: NineRouterUsage
  /** Forces the detail card open (fixtures); omitted means hover decides. */
  open?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const worst = worstNineRouterStatus(usage.accounts)
  const now = useNow(60_000)
  return (
    <HoverCard openDelay={150} closeDelay={80} open={open}>
      <HoverCardTrigger asChild>
        <span
          data-nine-router-usage=""
          className="inline-flex shrink-0 cursor-default items-center gap-1.5 rounded px-1 py-0.5 text-muted-foreground hover:bg-accent/70"
        >
          <span className="font-medium text-foreground">{NINE_ROUTER_LABEL}</span>
          <span className={cn(worst !== 'ok' && 'font-semibold', WORST_CLASS[worst])}>
            {t('auto.components.status.bar.NineRouterUsageChip.accounts', '{{total}} accounts', {
              total: usage.accounts.length
            })}
          </span>
          {usage.maxUtilization === null ? null : (
            <span>
              {t('auto.components.status.bar.NineRouterUsageChip.ceiling', 'ceiling {{percent}}%', {
                percent: usage.maxUtilization
              })}
            </span>
          )}
        </span>
      </HoverCardTrigger>
      <HoverCardContent
        side="top"
        align="start"
        sideOffset={8}
        variant="workspace-details"
        className="w-[460px]"
      >
        <NineRouterAccountsCard
          accounts={usage.accounts}
          maxUtilization={usage.maxUtilization}
          now={now}
        />
      </HoverCardContent>
    </HoverCard>
  )
}

/** Shown only while an agent session runs on the 9router choice; outside that mode nothing is read. */
export function NineRouterUsageChip({
  sessions
}: {
  sessions: readonly Pick<UsageAgentSession, 'account'>[]
}): React.JSX.Element | null {
  const active = sessions.some(
    ({ account }) => account.kind === 'account' && account.key === NINE_ROUTER_ACCOUNT_CHOICE
  )
  const pollMs = resolveNineRouterRefreshMs(
    useAppStore((s) => s.settings?.nineRouterUsageRefreshSeconds)
  )
  const [usage, setUsage] = useState<NineRouterUsage | null>(null)
  useEffect(() => {
    if (!active) {
      setUsage(null)
      return
    }
    let live = true
    const read = (): void => {
      void window.api.rateLimits
        .nineRouterUsage()
        .then((next) => live && setUsage(next))
        .catch(() => live && setUsage(NINE_ROUTER_UNREACHABLE))
    }
    // Reads now and on the configured interval, paused while the window is hidden.
    const stop = installWindowVisibilityInterval({
      run: read,
      intervalMs: pollMs
    })
    return () => {
      live = false
      stop()
    }
  }, [active, pollMs])
  return active ? <NineRouterUsageView usage={usage} /> : null
}
