import type { NativeChatNoticeLook } from '../../../../../../src/shared/native-chat/transcript/notices/native-chat-notice'
import { mobileTuiAgentLabel } from '../../../../agents/mobile-tui-agents'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { MobileNativeChatDivider } from '../MobileNativeChatDivider'

export function MobileNativeChatAgentSwitchDivider({
  look,
  fontScale
}: {
  look: Extract<NativeChatNoticeLook, { kind: 'agent-switch' }>
  fontScale: number
}): React.JSX.Element {
  const t = useMobileTranslation()
  return (
    <MobileNativeChatDivider
      label={t('chat.notice.harnessSwitched', 'Switched from {{from}} to {{to}}', {
        from: mobileTuiAgentLabel(look.mark.fromAgent),
        to: mobileTuiAgentLabel(look.mark.toAgent)
      })}
      fontScale={fontScale}
    />
  )
}
