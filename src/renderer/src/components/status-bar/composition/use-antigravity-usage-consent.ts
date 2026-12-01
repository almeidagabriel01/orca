import { useEffect, useState } from 'react'
import type { Translate } from '@/i18n/use-translate'
import {
  disableAntigravityUsageMeter,
  enableAntigravityUsageMeter
} from '../usage/AntigravityUsageDisclaimerDialog'

/** The opt-in Antigravity meter's consent prompt and its enable/disable actions. */
export function useAntigravityUsageConsent(
  remoteOwned: boolean,
  closeMenus: () => void,
  t: Translate
) {
  const [disclaimerOpen, setAntigravityDisclaimerOpen] = useState(false)
  useEffect(() => {
    // Why: a consent prompt opened on a local workspace must not reappear after visiting a remote one.
    if (remoteOwned) {
      setAntigravityDisclaimerOpen(false)
    }
  }, [remoteOwned])
  return {
    antigravityDisclaimerOpen: disclaimerOpen && !remoteOwned,
    setAntigravityDisclaimerOpen,
    handleRequestEnableAntigravityUsage: (): void => {
      if (remoteOwned) {
        return
      }
      closeMenus()
      setAntigravityDisclaimerOpen(true)
    },
    handleConfirmEnableAntigravityUsage: (): void => {
      if (remoteOwned) {
        return
      }
      enableAntigravityUsageMeter(t)
    },
    handleDisableAntigravityUsage: (): void => {
      closeMenus()
      disableAntigravityUsageMeter(t)
    }
  }
}
