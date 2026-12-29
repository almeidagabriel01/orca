import type { NormalizedClaudeAccountSelectionTarget } from '../../claude-accounts/selection/runtime-selection'
import { withoutServedClaudeAccounts } from '../../nine-router/nine-router-served-accounts'
import { resolveInactiveClaudeAccounts } from '../../rate-limits/inactive-claude-accounts'
import type { GlobalSettings } from '#shared/settings/global-settings-types'

/** An account the 9router reports on is not read natively too (one call per login, not two). */
export function inactiveClaudeUsageAccounts(
  settings: GlobalSettings,
  shown: NormalizedClaudeAccountSelectionTarget
) {
  return withoutServedClaudeAccounts(
    resolveInactiveClaudeAccounts(settings, shown),
    settings,
    Date.now()
  )
}
