import React from 'react'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'

/** A chat billed to a key or gcloud: the chip names the billing source instead of quota. */
export function StatusBarChatBillingChip({
  provider,
  billing,
  chipClass,
  icon,
  compact,
  measuring,
  hostLabel
}: {
  provider: ProviderRateLimits['provider']
  billing: { name: string; short: string; label: string }
  chipClass: string
  icon: React.ReactNode
  compact: boolean
  measuring: boolean
  hostLabel?: string
}): React.JSX.Element {
  const title = [`${getProviderDisplayName(provider)} · ${billing.label}`, hostLabel]
  return (
    <span className={chipClass} title={measuring ? undefined : title.filter(Boolean).join('\n')}>
      {icon}
      <span>{compact ? billing.short : billing.name}</span>
    </span>
  )
}
