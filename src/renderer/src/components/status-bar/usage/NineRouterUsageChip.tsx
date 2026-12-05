import React from 'react'
import {
  NINE_ROUTER_ACCOUNT_CHOICE,
  NINE_ROUTER_LABEL,
  type NineRouterUsage
} from '../../../../../shared/nine-router/nine-router-contract'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { useNow } from '@/lib/window-activity/use-now'
import { NineRouterAccountsCard, worstNineRouterStatus } from './NineRouterAccountsCard'
import { TONE } from './usage-pace-caption'
import type { UsageAgentSession } from './usage-account-sessions'
import type { NineRouterReading } from './use-nine-router-usage'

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
          <span className={cn('font-medium text-foreground', WORST_CLASS[worst])}>
            {NINE_ROUTER_LABEL}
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

/**
 * The 9router's ceiling and detail card beside its per-account chips. Without per-account data it
 * stays the old fallback, and only while an agent session runs on the 9router choice.
 */
export function NineRouterUsageChip({
  sessions,
  reading
}: {
  sessions: readonly Pick<UsageAgentSession, 'account'>[]
  reading: NineRouterReading | null
}): React.JSX.Element | null {
  const usage = reading?.usage ?? null
  if (usage?.reachable && usage.accounts.length > 0) {
    return <NineRouterAccountsChip usage={usage} />
  }
  const active = sessions.some(
    ({ account }) => account.kind === 'account' && account.key === NINE_ROUTER_ACCOUNT_CHOICE
  )
  return active ? <NineRouterUsageView usage={usage} /> : null
}
