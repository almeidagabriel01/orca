import type React from 'react'
import type { Translate } from '@/i18n/use-translate'
import { ClaudeSwitcherMenu } from '../accounts/ClaudeSwitcherMenu'
import { CodexSwitcherMenu } from '../accounts/CodexSwitcherMenu'
import { AntigravitySwitcherMenu } from '../accounts/AntigravitySwitcherMenu'
import { AntigravitySignInCard } from '../accounts/AntigravitySignInCard'
import { ProviderDetailsMenu } from './ProviderDetailsMenu'
import { isOwnerNotSetUpPlaceholder } from './owner-usage-rate-limits'
import type { OwnerUsageRateLimits } from './use-owner-usage-rate-limits'
import type { UsageRowChip } from '../composition/status-bar-usage-chips'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type UsageRowMenuContext = {
  ownerUsage: OwnerUsageRateLimits
  sessionOwner: RuntimeClientTarget | null
  hostLabel?: string
  t: Translate
}

/** A usage popover row's submenu: account switching, detail panel or sign-in; null keeps the plain row. */
export function renderUsageRowMenu(
  ctx: UsageRowMenuContext,
  p: UsageRowChip['p'],
  rowNode: React.ReactNode,
  entry: UsageRowChip,
  renderRowWithAction?: (action: React.ReactNode) => React.ReactNode
): React.ReactNode {
  const { ownerUsage, sessionOwner, hostLabel, t } = ctx
  // Why: a placeholder has nothing to drill into; its row opens the host's accounts.
  if (isOwnerNotSetUpPlaceholder(p)) {
    return null
  }
  // Why: another account's row opens its own reading; switching stays on the selected row.
  if (entry.accountLabel !== undefined && !entry.selected) {
    return (
      <ProviderDetailsMenu
        provider={p}
        asSubmenu
        triggerContent={rowNode}
        variant="account"
        accountLabel={entry.accountLabel}
        ariaLabel={t(
          'auto.components.status.bar.UsageRosterPanel.openDetails',
          'Open usage details'
        )}
      />
    )
  }
  // Claude/Codex detail panels also expose account switching and runtime controls.
  if (p.provider === 'claude') {
    return (
      <ClaudeSwitcherMenu
        claude={p}
        ownerUsage={ownerUsage}
        asSubmenu
        triggerContent={rowNode}
        renderTriggerContent={renderRowWithAction}
      />
    )
  }
  if (p.provider === 'codex') {
    return (
      <CodexSwitcherMenu
        codex={p}
        ownerUsage={ownerUsage}
        asSubmenu
        triggerContent={rowNode}
        renderTriggerContent={renderRowWithAction}
      />
    )
  }
  const antigravitySignIn =
    p.provider === 'antigravity' && sessionOwner ? (
      <AntigravitySignInCard owner={sessionOwner} hostLabel={hostLabel} />
    ) : undefined
  if (p.provider === 'antigravity') {
    return (
      <AntigravitySwitcherMenu
        antigravity={p}
        ownerUsage={ownerUsage}
        asSubmenu
        triggerContent={rowNode}
        topContent={antigravitySignIn}
      />
    )
  }
  return (
    <ProviderDetailsMenu
      provider={p}
      asSubmenu
      triggerContent={rowNode}
      ariaLabel={t('auto.components.status.bar.UsageRosterPanel.openDetails', 'Open usage details')}
    />
  )
}
