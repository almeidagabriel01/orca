import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { syncAccountsNow } from '@/runtime/provider-accounts/account-sync-observer'

/** Forces an accounts and credentials exchange with every saved host. */
export function AccountSyncButton(): React.JSX.Element | null {
  const t = useTranslate()
  const ids = useAppStore(
    useShallow((s) => s.runtimeEnvironments.map((environment) => environment.id))
  )
  const [busy, setBusy] = useState(false)
  if (ids.length === 0) {
    return null
  }
  const run = async (): Promise<void> => {
    setBusy(true)
    try {
      const results = await syncAccountsNow(ids)
      if (results.includes('failed')) {
        toast.error(
          t(
            'auto.components.settings.AccountSyncButton.failed',
            'Could not sync accounts with every host.'
          )
        )
      } else {
        toast.success(t('auto.components.settings.AccountSyncButton.done', 'Accounts synced.'))
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex justify-end">
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void run()}>
        {t('auto.components.settings.AccountSyncButton.label', 'Sync now')}
      </Button>
    </div>
  )
}
