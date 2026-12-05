import React, { useEffect, useState } from 'react'
import {
  NINE_ROUTER_ACCOUNT_CHOICE,
  type NineRouterUsage
} from '../../../../../shared/nine-router/nine-router-contract'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { OwnerUsageRateLimits } from './use-owner-usage-rate-limits'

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
      <span className="font-medium text-foreground">9router</span>
      <span>{label}</span>
    </span>
  )
}

/** Shown only while the 9router choice is active; outside that mode nothing is read. */
export function NineRouterUsageChip({
  ownerUsage
}: {
  ownerUsage: Pick<OwnerUsageRateLimits, 'accounts'>
}): React.JSX.Element | null {
  const { claude, codex } = ownerUsage.accounts ?? {}
  const active =
    claude?.activeAccountId === NINE_ROUTER_ACCOUNT_CHOICE ||
    codex?.activeAccountId === NINE_ROUTER_ACCOUNT_CHOICE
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
    read()
    const id = setInterval(read, POLL_MS)
    return () => {
      live = false
      clearInterval(id)
    }
  }, [active])
  return active ? <NineRouterUsageView usage={usage} /> : null
}
