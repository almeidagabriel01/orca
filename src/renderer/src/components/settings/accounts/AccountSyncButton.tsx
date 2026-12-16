import { useState } from 'react'
import { useShallow } from '@/store/shallow'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useTranslate } from '@/i18n/use-translate'
import { syncAccountsNow } from '@/runtime/provider-accounts/account-sync-observer'

/** Forces an accounts and credentials exchange with every saved host. */
export function AccountSyncButton(): React.JSX.Element | null {
  const t = useTranslate()
  const ids = useAppStoreKey(
    'runtimeEnvironments',
    useShallow((environments) => environments.map((environment) => environment.id))
  )
  const [busy, setBusy] = useState(false)
  if (ids.length === 0) {
    return null
  }
  const run = (): void => {
    setBusy(true)
    void syncAccountsNow(ids)
      .then((results) =>
        results.includes('failed')
          ? toast.error(
              t(
                'auto.components.settings.AccountSyncButton.failed',
                'Could not sync accounts with every host.'
              )
            )
          : toast.success(t('auto.components.settings.AccountSyncButton.done', 'Accounts synced.'))
      )
      .finally(() => setBusy(false))
  }
  return (
    <div className="flex justify-end">
      <Button variant="outline" size="sm" disabled={busy} onClick={run}>
        {t('auto.components.settings.AccountSyncButton.label', 'Sync now')}
      </Button>
    </div>
  )
}
