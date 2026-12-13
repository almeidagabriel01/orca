import { Eye } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { AntigravityAccountState } from '../../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import { Button } from '../../../ui/button'
import { AccountCard } from '../account-card'
import { AntigravityAgySignedInCard } from './AntigravityAgySignedInCard'
import { antigravityUnreadAccountCopy } from './antigravity-unread-account-copy'

/** agy is signed in but its keychain wasn't read: the last verified login stands in when known. */
export function AntigravityAgyUnreadCard({
  state,
  error,
  busy,
  onShow
}: {
  state: AntigravityAccountState | null
  error: React.ReactNode
  busy: boolean
  onShow: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const copy = antigravityUnreadAccountCopy(state, t)
  if (copy.title === t('accounts.antigravity.signedInUnread', 'agy is signed in')) {
    return <AntigravityAgySignedInCard error={error} busy={busy} onShow={onShow} />
  }
  return (
    <AccountCard
      title={copy.title}
      detail={error ?? <span className="min-w-0">{copy.detail}</span>}
      actions={
        <Button size="xs" variant="ghost-muted" disabled={busy} onClick={onShow}>
          <Eye />
          {t('accounts.antigravity.showAccount', 'Show account')}
        </Button>
      }
    />
  )
}
