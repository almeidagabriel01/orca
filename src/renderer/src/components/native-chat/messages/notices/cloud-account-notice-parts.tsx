import { Button } from '@/components/ui/button'
import type { Translate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import type { CloudStartProblem } from '../../../../../../shared/agent-launch/cloud/cloud-run-contract'

/** Why Orca stopped reading and answering an open cloud session: its account left this host, or its
 *  folder holds another login. Title, body and button for the chat's cloud notice. `account` is
 *  absent for a guest, who may not see it nor sign in to it. */
export function cloudAccountNoticeParts(
  t: Translate,
  problem: Extract<
    CloudStartProblem['code'],
    'cloud_account_not_connected' | 'cloud_account_changed'
  >,
  account: string | undefined
): [title: string, body: string, action: React.ReactNode] {
  const named = { account: account ?? t('cloudRunAccount.unnamed', 'This session’s account') }
  return [
    problem === 'cloud_account_changed'
      ? t('cloudRunAccount.changedTitle', '{{account}} now has another login', named)
      : t('cloudRunAccount.notConnectedTitle', '{{account}} isn’t connected', named),
    t(
      'cloudRunAccount.openBody',
      'The session is still in the cloud. Orca won’t read or answer it with another account. Sign in to the same account again on the computer that runs this chat.'
    ),
    account ? (
      <Button
        size="sm"
        onClick={() => {
          appStoreActions.openSettingsTarget({
            pane: 'accounts',
            repoId: null,
            sectionId: 'accounts-claude'
          })
          appStoreActions.openSettingsPage()
        }}
      >
        {t('cloudRunAccount.signIn', 'Sign in')}
      </Button>
    ) : null
  ]
}
