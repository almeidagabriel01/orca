import { useAppStore } from '../../../store/index'
import { normalizeStatusBarUsageAccounts } from '../../../../../shared/status-bar/status-bar-usage-accounts'
import { normalizeStatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import { normalizeStatusBarUsageWindows } from '../../../../../shared/status-bar/status-bar-usage-windows'

/** The usage row's density, accounts, and window-filter settings. */
export function useStatusBarUsagePreferences() {
  const statusBarUsageMode = normalizeStatusBarUsageMode(useAppStore((s) => s.statusBarUsageMode))
  const setStatusBarUsageMode = useAppStore((s) => s.setStatusBarUsageMode)
  const statusBarUsageAccounts = normalizeStatusBarUsageAccounts(
    useAppStore((s) => s.statusBarUsageAccounts)
  )
  const setStatusBarUsageAccounts = useAppStore((s) => s.setStatusBarUsageAccounts)
  const statusBarUsageWindows = normalizeStatusBarUsageWindows(
    useAppStore((s) => s.statusBarUsageWindows)
  )
  const setStatusBarUsageWindows = useAppStore((s) => s.setStatusBarUsageWindows)
  return {
    statusBarUsageMode,
    setStatusBarUsageMode,
    statusBarUsageAccounts,
    setStatusBarUsageAccounts,
    statusBarUsageWindows,
    setStatusBarUsageWindows
  }
}
