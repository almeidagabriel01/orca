import type { StoreApi } from 'zustand'
import {
  DEFAULT_CLAUDE_IDLE_RENEWAL_MINUTES,
  normalizeClaudeIdleRenewalMinutes
} from '../../../../../shared/agent-accounts/claude/claude-idle-renewal-interval'
import type { AppState } from '../../types'
import type { UISlicePreferences } from './ui-slice-contract-preferences'
import {
  DEFAULT_STATUS_BAR_USAGE_ACCOUNTS,
  normalizeStatusBarUsageAccounts
} from '../../../../../shared/status-bar/status-bar-usage-accounts'
import {
  DEFAULT_STATUS_BAR_USAGE_FORMAT,
  normalizeStatusBarUsageFormat
} from '../../../../../shared/status-bar/status-bar-usage-format'
import {
  DEFAULT_STATUS_BAR_USAGE_ORDER,
  normalizeStatusBarUsageOrder
} from '../../../../../shared/status-bar/status-bar-usage-order'
import {
  DEFAULT_STATUS_BAR_USAGE_MODE,
  normalizeStatusBarUsageMode
} from '../../../../../shared/status-bar/status-bar-usage-mode'
import {
  DEFAULT_STATUS_BAR_USAGE_WINDOWS,
  normalizeStatusBarUsageWindows
} from '../../../../../shared/status-bar/status-bar-usage-windows'
import {
  DEFAULT_STATUS_BAR_SHOW_ANTIGRAVITY_CLAUDE_GPT,
  DEFAULT_STATUS_BAR_SHOW_FABLE,
  normalizeStatusBarShowAntigravityClaudeGpt,
  normalizeStatusBarShowFable
} from '../../../../../shared/status-bar/status-bar-secondary-pools'

type StatusBarUsagePreferenceActions = Pick<
  UISlicePreferences,
  | 'statusBarUsageFormat'
  | 'setStatusBarUsageFormat'
  | 'statusBarUsageOrder'
  | 'setStatusBarUsageOrder'
  | 'statusBarUsageAccounts'
  | 'setStatusBarUsageAccounts'
  | 'statusBarUsageWindows'
  | 'setStatusBarUsageWindows'
  | 'statusBarShowFable'
  | 'claudeIdleRenewalMinutes'
  | 'setClaudeIdleRenewalMinutes'
  | 'setStatusBarShowFable'
  | 'statusBarShowAntigravityClaudeGpt'
  | 'setStatusBarShowAntigravityClaudeGpt'
  | 'statusBarUsageMode'
  | 'setStatusBarUsageMode'
>

export function createStatusBarUsagePreferenceActions(
  set: StoreApi<AppState>['setState'],
  get: StoreApi<AppState>['getState']
): StatusBarUsagePreferenceActions {
  return {
    statusBarUsageFormat: { ...DEFAULT_STATUS_BAR_USAGE_FORMAT },
    setStatusBarUsageFormat: (format) => {
      const statusBarUsageFormat = normalizeStatusBarUsageFormat(format)
      window.api.ui.set({ statusBarUsageFormat }).catch(console.error)
      set({ statusBarUsageFormat })
    },
    statusBarUsageOrder: [...DEFAULT_STATUS_BAR_USAGE_ORDER],
    setStatusBarUsageOrder: (order) => {
      const statusBarUsageOrder = normalizeStatusBarUsageOrder(order)
      window.api.ui.set({ statusBarUsageOrder }).catch(console.error)
      set({ statusBarUsageOrder })
    },
    statusBarUsageAccounts: DEFAULT_STATUS_BAR_USAGE_ACCOUNTS,
    setStatusBarUsageAccounts: (accounts) => {
      const statusBarUsageAccounts = normalizeStatusBarUsageAccounts(accounts)
      window.api.ui.set({ statusBarUsageAccounts }).catch(console.error)
      set({ statusBarUsageAccounts })
    },
    statusBarUsageWindows: DEFAULT_STATUS_BAR_USAGE_WINDOWS,
    setStatusBarUsageWindows: (windows) => {
      const statusBarUsageWindows = normalizeStatusBarUsageWindows(windows)
      window.api.ui.set({ statusBarUsageWindows }).catch(console.error)
      set({ statusBarUsageWindows })
    },
    claudeIdleRenewalMinutes: DEFAULT_CLAUDE_IDLE_RENEWAL_MINUTES,
    setClaudeIdleRenewalMinutes: (minutes) => {
      const claudeIdleRenewalMinutes = normalizeClaudeIdleRenewalMinutes(minutes)
      window.api.ui.set({ claudeIdleRenewalMinutes }).catch(console.error)
      set({ claudeIdleRenewalMinutes })
    },
    statusBarShowFable: DEFAULT_STATUS_BAR_SHOW_FABLE,
    setStatusBarShowFable: (show) => {
      const statusBarShowFable = normalizeStatusBarShowFable(show)
      window.api.ui.set({ statusBarShowFable }).catch(console.error)
      set({ statusBarShowFable })
    },
    statusBarShowAntigravityClaudeGpt: DEFAULT_STATUS_BAR_SHOW_ANTIGRAVITY_CLAUDE_GPT,
    setStatusBarShowAntigravityClaudeGpt: (show) => {
      const statusBarShowAntigravityClaudeGpt = normalizeStatusBarShowAntigravityClaudeGpt(show)
      window.api.ui.set({ statusBarShowAntigravityClaudeGpt }).catch(console.error)
      set({ statusBarShowAntigravityClaudeGpt })
    },
    statusBarUsageMode: DEFAULT_STATUS_BAR_USAGE_MODE,
    setStatusBarUsageMode: (mode) => {
      const normalized = normalizeStatusBarUsageMode(mode)
      // Why: choosing either mode discovers the selector; old hosts never arm the new notice.
      const updates = {
        statusBarUsageMode: normalized,
        ...(!get().statusBarCompactChangeNoticeDismissed
          ? { statusBarCompactChangeNoticeDismissed: true }
          : {})
      }
      window.api.ui.set(updates).catch(console.error)
      set(updates)
    }
  }
}
