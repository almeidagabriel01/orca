import { Clock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { continuesAfterUsageLimit } from '#shared/native-chat/settings/native-chat-usage-limit-auto-continue'
import {
  openUsageLimitContinueSetting,
  turnOnUsageLimitAutoContinue,
  type NativeChatUsageLimitAutoContinueState
} from './native-chat-usage-limit-auto-continue-setting'

/** The clock as a labeled toggle: pressed names when Orca continues; off says so. */
export function AutoContinueLabeledTool({
  auto,
  autoTime,
  agent,
  disabled = false
}: {
  auto: NativeChatUsageLimitAutoContinueState
  autoTime: string | null
  /** The chat's agent, whose own automatic switching choice this follows. */
  agent?: string
  disabled?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const settingOn = useAppStoreKey('settings', (settings) =>
    continuesAfterUsageLimit(settings, agent)
  )
  const scheduled = auto.kind === 'scheduled'
  // Off with the setting off: the clock turns it on here, and the host schedules this chat. The
  // host also says off for a chat it can't continue while the setting is on; that opens Settings.
  const onClick = scheduled
    ? auto.cancel
    : auto.kind === 'off' && !settingOn
      ? turnOnUsageLimitAutoContinue
      : openUsageLimitContinueSetting
  const inert = disabled || (scheduled && auto.cancelDisabled)
  return (
    <Button
      type="button"
      variant="chat-tool"
      size="xs"
      aria-pressed={scheduled ? true : auto.kind === 'off' && !settingOn ? false : undefined}
      // Why aria-disabled: a natively disabled button drops focus.
      aria-disabled={inert || undefined}
      onClick={inert ? undefined : onClick}
    >
      <Clock />
      <span className="tabular-nums">
        {scheduled
          ? t('components.native-chat.usageLimitActions.continueAtToggle', 'Continue at {{time}}', {
              time: autoTime
            })
          : t('components.native-chat.usageLimitActions.autoContinueOff', 'Auto-continue off')}
      </span>
    </Button>
  )
}
