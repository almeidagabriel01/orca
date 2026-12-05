import React from 'react'
import type {
  NineRouterAccount,
  NineRouterAccountStatus,
  NineRouterAccountWindow
} from '../../../../../shared/nine-router/nine-router-contract'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  getUsageSeverity,
  type UsageColorRule
} from '../../../../../shared/agent-usage/pace/usage-pace'
import { SEVERITY_TEXT_CLASS, TONE } from './usage-pace-caption'
import { useUsageColorRule } from './use-usage-color-rule'

const STATUS_CLASS: Record<NineRouterAccountStatus, string> = {
  ok: TONE.green,
  evitado: TONE.amber,
  limitado: TONE.red
}

const DAY_MS = 86_400_000

/** Worst account decides the chip's tone: limited beats avoided beats ok. */
export function worstNineRouterStatus(
  accounts: readonly NineRouterAccount[]
): NineRouterAccountStatus {
  if (accounts.some((a) => a.status === 'limitado')) {
    return 'limitado'
  }
  return accounts.some((a) => a.status === 'evitado') ? 'evitado' : 'ok'
}

function formatReset(resetAt: string | null, now: number, locale: string): string {
  const at = resetAt ? Date.parse(resetAt) : Number.NaN
  if (Number.isNaN(at)) {
    return ''
  }
  const date = new Date(at)
  return at - now < DAY_MS
    ? date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
}

function WindowCell({
  window,
  now,
  locale,
  rule
}: {
  window: NineRouterAccountWindow | null
  now: number
  locale: string
  rule: UsageColorRule
}): React.JSX.Element {
  const reset = window ? formatReset(window.resetAt, now, locale) : ''
  return (
    <span className="tabular-nums" data-nine-router-window="">
      <span
        className={window ? SEVERITY_TEXT_CLASS[getUsageSeverity(window.usedPercent, rule)] : ''}
      >
        {window ? `${Math.round(window.usedPercent)}%` : '—'}
      </span>
      {reset ? <span className="ml-1 text-[10px] text-muted-foreground">↻ {reset}</span> : null}
    </span>
  )
}

/** Per-account 5h and weekly use, active agents and status, under the routing ceiling. */
export function NineRouterAccountsCard({
  accounts,
  maxUtilization,
  now
}: {
  accounts: readonly NineRouterAccount[]
  maxUtilization: number | null
  now: number
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const rule = useUsageColorRule()
  const statusLabel: Record<NineRouterAccountStatus, string> = {
    ok: t('auto.components.status.bar.NineRouterAccountsCard.ok', 'ok'),
    evitado: t('auto.components.status.bar.NineRouterAccountsCard.avoided', 'avoided'),
    limitado: t('auto.components.status.bar.NineRouterAccountsCard.limited', 'limited')
  }
  return (
    <div className="text-xs" data-nine-router-accounts="">
      <div className="mb-1.5 flex items-center justify-between font-medium">
        <span>
          {t('auto.components.status.bar.NineRouterAccountsCard.title', '9router accounts')}
        </span>
        {maxUtilization === null ? null : (
          <span className="text-muted-foreground">
            {t(
              'auto.components.status.bar.NineRouterAccountsCard.ceiling',
              'ceiling {{percent}}%',
              {
                percent: maxUtilization
              }
            )}
          </span>
        )}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto_auto] items-baseline gap-x-3 gap-y-1">
        <span />
        <span className="text-[10px] text-muted-foreground">
          {t('auto.components.status.bar.NineRouterAccountsCard.fiveHour', '5h')}
        </span>
        <span className="text-[10px] text-muted-foreground">
          {t('auto.components.status.bar.NineRouterAccountsCard.weekly', 'weekly')}
        </span>
        <span className="text-[10px] text-muted-foreground">
          {t('auto.components.status.bar.NineRouterAccountsCard.agents', 'agents')}
        </span>
        <span />
        {accounts.map((a) => (
          <React.Fragment key={a.id}>
            <span className="truncate" title={`${a.label} · ${a.provider}`}>
              {a.label}
              <span className="ml-1 text-[10px] text-muted-foreground">{a.provider}</span>
              {a.maxUtilization === undefined ? null : (
                <span className="ml-1 text-[10px] text-muted-foreground">
                  {t(
                    'auto.components.status.bar.NineRouterAccountsCard.ceilingShort',
                    '≤{{percent}}%',
                    {
                      percent: a.maxUtilization
                    }
                  )}
                </span>
              )}
            </span>
            <WindowCell window={a.window5h} now={now} locale={locale} rule={rule} />
            <WindowCell window={a.window7d} now={now} locale={locale} rule={rule} />
            <span className="tabular-nums">{a.activeAgents}</span>
            <span className={cn('font-semibold', STATUS_CLASS[a.status])}>
              {statusLabel[a.status]}
            </span>
          </React.Fragment>
        ))}
      </div>
    </div>
  )
}
