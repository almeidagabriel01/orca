import React, { useEffect, useState } from 'react'
import {
  NINE_ROUTER_ACCOUNT_CHOICE,
  NINE_ROUTER_LABEL,
  type NineRouterUsage
} from '../../../../../shared/nine-router/nine-router-contract'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import type { UsageAgentSession } from './usage-account-sessions'

const POLL_MS = 60_000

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

/** Shown only while an agent session runs on the 9router choice; outside that mode nothing is read. */
export function NineRouterUsageChip({
  sessions
}: {
  sessions: readonly Pick<UsageAgentSession, 'account'>[]
}): React.JSX.Element | null {
  const active = sessions.some(
    ({ account }) => account.kind === 'account' && account.key === NINE_ROUTER_ACCOUNT_CHOICE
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
        .catch(() => live && setUsage({ reachable: false, providers: [] }))
    }
    // Reads now and every minute, paused while the window is hidden.
    const stop = installWindowVisibilityInterval({ run: read, intervalMs: POLL_MS })
    return () => {
      live = false
      stop()
    }
  }, [active])
  return active ? <NineRouterUsageView usage={usage} /> : null
}
