import { normalizeClaudeIdleRenewalMinutes } from '../../../shared/agent-accounts/claude/claude-idle-renewal-interval'
import type { PersistedState } from '../../../shared/orca-profiles/persisted-state-types'
import { normalizeStatusBarUsageAccounts } from '../../../shared/status-bar/status-bar-usage-accounts'
import { normalizeStatusBarUsageWindows } from '../../../shared/status-bar/status-bar-usage-windows'
import {
  normalizeStatusBarShowAntigravityClaudeGpt,
  normalizeStatusBarShowFable
} from '../../../shared/status-bar/status-bar-secondary-pools'
import { normalizeStatusBarUsageOrder } from '../../../shared/status-bar/status-bar-usage-order'

export function statusBarUsageUIUpdate(
  updates: Partial<PersistedState['ui']>,
  stored: PersistedState['ui'] | undefined
) {
  return {
    statusBarUsageAccounts: normalizeStatusBarUsageAccounts(
      updates.statusBarUsageAccounts ?? stored?.statusBarUsageAccounts
    ),
    statusBarUsageWindows: normalizeStatusBarUsageWindows(
      updates.statusBarUsageWindows ?? stored?.statusBarUsageWindows
    ),
    claudeIdleRenewalMinutes: normalizeClaudeIdleRenewalMinutes(
      updates.claudeIdleRenewalMinutes ?? stored?.claudeIdleRenewalMinutes
    ),
    statusBarShowFable: normalizeStatusBarShowFable(
      updates.statusBarShowFable ?? stored?.statusBarShowFable
    ),
    statusBarShowAntigravityClaudeGpt: normalizeStatusBarShowAntigravityClaudeGpt(
      updates.statusBarShowAntigravityClaudeGpt ?? stored?.statusBarShowAntigravityClaudeGpt
    ),
    statusBarUsageOrder: normalizeStatusBarUsageOrder(
      updates.statusBarUsageOrder ?? stored?.statusBarUsageOrder
    )
  }
}
