import { normalizeClaudeRuntimeSelection } from '../../claude-accounts/selection/runtime-selection'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../shared/agent-accounts/host-system-default-usage'
import { withoutServedClaudeAccounts } from '../../nine-router/nine-router-served-accounts'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'

/** Saved Claude accounts whose usage is read while another account is selected. */
export function inactiveClaudeUsageAccounts(settings: GlobalSettings) {
  const selection = normalizeClaudeRuntimeSelection(settings)
  const activeIds = new Set([selection.host, ...Object.values(selection.wsl)].filter(Boolean))
  const inactive = settings.claudeManagedAccounts
    .filter((account) => !activeIds.has(account.id))
    .map((account) => ({
      id: account.id,
      managedAuthRuntime: account.managedAuthRuntime,
      wslDistro: account.wslDistro,
      wslLinuxAuthPath: account.wslLinuxAuthPath
    }))
  // System default has no saved id, so it is read under its own key while a saved host account is selected.
  // Why: an account the 9router reports on is not read natively too (one call per login, not two).
  const unserved = withoutServedClaudeAccounts(inactive, settings, Date.now())
  return selection.host ? [...unserved, { id: HOST_SYSTEM_DEFAULT_USAGE_IDS.claude }] : unserved
}
