import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import { normalizeStatusBarUsageAccounts } from '../../../../../shared/status-bar/status-bar-usage-accounts'
import { normalizeStatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import { normalizeStatusBarUsageWindows } from '../../../../../shared/status-bar/status-bar-usage-windows'
import { normalizeStatusBarUsageOrder } from '../../../../../shared/status-bar/status-bar-usage-order'

/** The usage row's density, accounts, and window-filter settings. */
export function useStatusBarUsagePreferences() {
  const statusBarUsageMode = normalizeStatusBarUsageMode(useAppStoreKey('statusBarUsageMode'))
  const setStatusBarUsageMode = appStoreActions.setStatusBarUsageMode
  const statusBarUsageAccounts = normalizeStatusBarUsageAccounts(
    useAppStoreKey('statusBarUsageAccounts')
  )
  const setStatusBarUsageAccounts = appStoreActions.setStatusBarUsageAccounts
  const statusBarUsageWindows = normalizeStatusBarUsageWindows(
    useAppStoreKey('statusBarUsageWindows')
  )
  const setStatusBarUsageWindows = appStoreActions.setStatusBarUsageWindows
  const statusBarUsageOrder = normalizeStatusBarUsageOrder(useAppStoreKey('statusBarUsageOrder'))
  const setStatusBarUsageOrder = appStoreActions.setStatusBarUsageOrder
  return {
    statusBarUsageMode,
    setStatusBarUsageMode,
    statusBarUsageAccounts,
    setStatusBarUsageAccounts,
    statusBarUsageWindows,
    setStatusBarUsageWindows,
    statusBarUsageOrder,
    setStatusBarUsageOrder
  }
}
