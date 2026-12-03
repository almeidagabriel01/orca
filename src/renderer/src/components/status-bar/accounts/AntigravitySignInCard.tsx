import { TriangleAlert } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { AntigravityChatSignInFlowPanel } from '../../provider-accounts/AntigravityChatSignInFlowPanel'
import { antigravityChatSignInPrompt } from '../../provider-accounts/antigravity-chat-runtime-sign-in-policy'
import {
  useAntigravityChatSignIn,
  useAntigravityChatSignInControls,
  type AntigravityChatSignInControls
} from '../../provider-accounts/use-antigravity-chat-sign-in'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

/** Guided one-time Antigravity login for a machine that has none (the sync never sends this token).
 *  Renders nothing once the host is signed in, so the machine is independent afterwards. */
export function AntigravitySignInCard({
  owner,
  hostLabel
}: {
  owner: RuntimeClientTarget
  hostLabel?: string
}): React.JSX.Element | null {
  const prompt = antigravityChatSignInPrompt(useAntigravityChatSignIn(owner))
  const signIn = useAntigravityChatSignInControls({ owner, label: hostLabel, disabled: false })
  return <AntigravitySignInCardView prompt={prompt} hostLabel={hostLabel} signIn={signIn} />
}

/** The card itself, free of host reads so fixtures and tests can drive every state. */
export function AntigravitySignInCardView({
  prompt,
  hostLabel,
  signIn
}: {
  prompt: ReturnType<typeof antigravityChatSignInPrompt>
  hostLabel?: string
  signIn: AntigravityChatSignInControls
}): React.JSX.Element | null {
  const t = useTranslate()
  if (prompt === null) {
    return null
  }
  const title = (
    <div className="flex items-center gap-1.5 text-[13px] font-medium">
      <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-status-warning-text" />
      {hostLabel
        ? t('accounts.antigravity.syncNeedsSignInHost', 'Antigravity needs sign-in on {{host}}', {
            host: hostLabel
          })
        : t('accounts.antigravity.syncNeedsSignIn', 'Antigravity needs sign-in')}
    </div>
  )
  return (
    <div
      data-testid="antigravity-sync-sign-in-card"
      className="mx-2 mt-2 space-y-2 rounded-md border bg-card p-2.5 text-xs"
    >
      {prompt === 'signingIn' ? (
        <AntigravityChatSignInFlowPanel signIn={signIn} title={title} />
      ) : (
        <>
          {title}
          <p className="text-muted-foreground">
            {t(
              'accounts.antigravity.syncSignInHint',
              'Account sync does not copy this login. Sign in once here; this machine then works on its own.'
            )}
          </p>
          {signIn.alert ? (
            <p role="alert" className="text-destructive">
              {signIn.alert}
            </p>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline-strong"
            disabled={signIn.signInDisabled}
            onClick={signIn.start}
          >
            {t('accounts.antigravity.syncSignInAction', 'Sign in with Google')}
          </Button>
        </>
      )}
    </div>
  )
}
