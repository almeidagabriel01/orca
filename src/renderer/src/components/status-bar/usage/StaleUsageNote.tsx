import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getProviderUsageStatusLabel } from '../../../../../shared/agent-usage/status-copy/usage-error-copy'
import { formatTimeAgo } from './provider-usage-labels'

/** Under a row whose bars come from a failed read: how old they are, why, and a retry. */
export function StaleUsageNote({
  p,
  onRetry
}: {
  p: ProviderRateLimits
  onRetry?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const retry = (event: React.SyntheticEvent): void => {
    event.preventDefault()
    event.stopPropagation()
    onRetry?.()
  }
  return (
    <span
      data-usage-stale=""
      className="flex items-center gap-2 pl-[30px] text-[11px] text-muted-foreground"
    >
      <span className="min-w-0 break-words">
        {t(
          'components.status-bar.usage.accounts.staleReading',
          'Last updated {{time}} · {{reason}}',
          {
            time: formatTimeAgo(p.updatedAt, t),
            reason: getProviderUsageStatusLabel(p, t)
          }
        )}
      </span>
      {onRetry ? (
        <span
          role="button"
          tabIndex={0}
          onClick={retry}
          // Why: the surrounding menu row would otherwise take Enter/Space as opening the provider.
          onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && retry(event)}
          className="ml-auto shrink-0 rounded-md border border-border bg-secondary px-2 py-0.5 text-foreground"
        >
          {t('components.status-bar.usage.accounts.tryAgain', 'Try again')}
        </span>
      ) : null}
    </span>
  )
}
