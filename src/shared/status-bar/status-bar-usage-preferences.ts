import { normalizeClaudeIdleRenewalMinutes } from '../agent-accounts/claude/claude-idle-renewal-interval'
import type { PersistedUIState } from '../orca-profiles/persisted-ui-state-types'
import { normalizeUsagePercentageDisplay } from '../agent-usage/display/usage-percentage-display'
import { normalizeStatusBarUsageMode } from './status-bar-usage-mode'
import { normalizeStatusBarUsageAccounts } from './status-bar-usage-accounts'
import { normalizeStatusBarUsageWindows } from './status-bar-usage-windows'
import {
  normalizeStatusBarShowAntigravityClaudeGpt,
  normalizeStatusBarShowFable
} from './status-bar-secondary-pools'
import { normalizeStatusBarUsageFormat } from './status-bar-usage-format'
import { normalizeStatusBarUsageOrder } from './status-bar-usage-order'

type StatusBarUsagePreferences = Required<
  Pick<
    PersistedUIState,
    | 'usagePercentageDisplay'
    | 'statusBarUsageMode'
    | 'statusBarUsageAccounts'
    | 'statusBarUsageWindows'
    | 'statusBarShowFable'
    | 'claudeIdleRenewalMinutes'
    | 'statusBarShowAntigravityClaudeGpt'
    | 'statusBarUsageFormat'
    | 'statusBarUsageOrder'
  >
>

/** The status bar usage row's presentation preferences, each normalized from persisted UI state. */
export function normalizeStatusBarUsagePreferences(
  ui: Partial<StatusBarUsagePreferences>
): StatusBarUsagePreferences {
  return {
    usagePercentageDisplay: normalizeUsagePercentageDisplay(ui.usagePercentageDisplay),
    statusBarUsageMode: normalizeStatusBarUsageMode(ui.statusBarUsageMode),
    statusBarUsageAccounts: normalizeStatusBarUsageAccounts(ui.statusBarUsageAccounts),
    statusBarUsageWindows: normalizeStatusBarUsageWindows(ui.statusBarUsageWindows),
    statusBarShowFable: normalizeStatusBarShowFable(ui.statusBarShowFable),
    claudeIdleRenewalMinutes: normalizeClaudeIdleRenewalMinutes(ui.claudeIdleRenewalMinutes),
    statusBarShowAntigravityClaudeGpt: normalizeStatusBarShowAntigravityClaudeGpt(
      ui.statusBarShowAntigravityClaudeGpt
    ),
    statusBarUsageFormat: normalizeStatusBarUsageFormat(ui.statusBarUsageFormat),
    statusBarUsageOrder: normalizeStatusBarUsageOrder(ui.statusBarUsageOrder)
  }
}
