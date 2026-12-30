import React from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { ProviderRateLimits } from '#shared/agent-usage/rate-limits/rate-limit-types'
import type { UsagePercentageDisplay } from '#shared/agent-usage/display/usage-percentage-display'
import { getProviderDisplayName } from '#shared/agent-usage/display/usage-provider-windows'
import { getEarlierReadingLabel } from '#shared/agent-usage/status-copy/earlier-reading-copy'
import { getUsageChipDescription } from './UsageErrorAlert'
import { usedSections, windowWordLabel } from './usage-headline-sections'
import { formatResetsInCaption } from './usage-reset-caption'
import { formatUsagePercentageLabel } from './usage-percentage-label'
import { formatPaceSummary, getReadingPace } from './usage-pace-caption'
import { formatTimeAgo } from './provider-usage-labels'

/** Where and when a reading from another host was taken. */
export type UsageReadOn = { host: string; at: number }

export function formatReadOn(readOn: UsageReadOn, t: Translate): string {
  return t('components.status-bar.usage.accounts.readOn', 'Updated {{time}} on {{host}}', {
    time: formatTimeAgo(readOn.at, t),
    host: readOn.host
  })
}

/** The account's short name; which one is selected lives in the chip's tooltip and the popover. */
export function AccountChipName({ label }: { label: string }): React.JSX.Element {
  return <span className="max-w-24 min-w-0 truncate text-foreground">{label}</span>
}

export function SelectedAccountBadge(): React.JSX.Element {
  const t = useTranslate()
  return (
    <span
      data-usage-selected-account=""
      className="shrink-0 rounded border border-border px-1 text-[10px] leading-4 text-muted-foreground"
    >
      {t('components.status-bar.usage.accounts.selected', 'Selected')}
    </span>
  )
}

/** An account chip's hover text: whose it is, then every window with its reset and pace. */
export function formatAccountChipReading(
  p: ProviderRateLimits,
  {
    accountLabel,
    selected,
    display,
    locale
  }: {
    accountLabel: string
    selected: boolean
    display: UsagePercentageDisplay
    locale: string
  },
  t: Translate
): string {
  const now = Date.now()
  const names = { provider: getProviderDisplayName(p.provider), account: accountLabel }
  const heading = selected
    ? t(
        'components.status-bar.usage.accounts.chipTitleSelected',
        '{{provider}} · {{account}} (selected)',
        names
      )
    : t('components.status-bar.usage.accounts.chipTitle', '{{provider}} · {{account}}', names)
  const lines = usedSections(p, t).map((section) => {
    const pace = getReadingPace(p, section.window, now)
    return [
      `${windowWordLabel(p, section, t)}: ${formatUsagePercentageLabel(section.window.usedPercent, display, t)}`,
      formatResetsInCaption(section.window.resetsAt, now, locale, t),
      pace ? formatPaceSummary(pace, display, now, locale, t) : null
    ]
      .filter(Boolean)
      .join(' · ')
  })
  // A chip with no bars shows an alert or a dash, which only this explains.
  return [heading, getUsageChipDescription(p, t), ...lines, getEarlierReadingLabel(p, t, locale)]
    .filter(Boolean)
    .join('\n')
}

/** One account's chip: outlined so neighbours read apart. */
export function AccountUsageChip({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <span
      data-usage-account-chip=""
      className="inline-flex h-5 items-center rounded border border-border px-1.5"
    >
      {children}
    </span>
  )
}
