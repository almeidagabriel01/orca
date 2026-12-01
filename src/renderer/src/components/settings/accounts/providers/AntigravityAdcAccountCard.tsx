import { useTranslate } from '@/i18n/use-translate'
import type { AntigravityAccountState } from '../../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import { AccountCard, AccountCardTag } from '../account-card'

/** agy started with AGY_ADC_AUTH signs in with gcloud; the Google logins wait unused. */
export function AntigravityAdcAccountCard({
  state
}: {
  state: AntigravityAccountState | null
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <AccountCard
      title={t('accounts.antigravity.adcTitle', 'gcloud credentials')}
      tags={
        <AccountCardTag tone="runtime">
          {t('accounts.antigravity.environment', 'Environment')}
        </AccountCardTag>
      }
      detail={
        <span className="min-w-0">
          {/* Chats in Orca's own agy home (Gemini API key, Enterprise) launch without it. */}
          {state?.chatUsesAgy || state?.chatAgySignedOut
            ? t(
                'accounts.antigravity.adcAuth',
                'AGY_ADC_AUTH is set, so agy and chats use gcloud · unset it to use a Google account'
              )
            : t(
                'accounts.antigravity.adcAuthTerminal',
                'AGY_ADC_AUTH is set, so agy in the terminal uses gcloud · unset it to use a Google account'
              )}
        </span>
      }
    />
  )
}
