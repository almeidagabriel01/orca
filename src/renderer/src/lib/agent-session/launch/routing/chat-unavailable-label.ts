import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { ChatUnavailableReason } from '#shared/agent-launch/picker/agent-launch-picker-rows'

export function chatUnavailableLabel(
  reason: ChatUnavailableReason,
  t: Translate = translate
): string {
  switch (reason) {
    case 'check-failed':
      return t(
        'auto.components.tab.bar.QuickLaunchButton.chatCheckFailed',
        'Couldn’t check chat availability'
      )
    case 'not-installed':
      return t('auto.components.tab.bar.QuickLaunchButton.chatNotInstalled', 'Not installed')
    case 'ssh':
      return t('auto.components.tab.bar.QuickLaunchButton.chatNotOverSsh', 'No chat over SSH')
    case 'wsl':
      return t('auto.components.tab.bar.QuickLaunchButton.chatNotInWsl', 'No chat in WSL')
    case 'subfolder':
      return t(
        'auto.components.tab.bar.QuickLaunchButton.chatNotInSubfolder',
        'No chat in a subfolder'
      )
    case 'not-on-host':
      return t('auto.components.tab.bar.QuickLaunchButton.chatNotOnHost', 'No chat on this host')
    case 'windows':
      return t(
        'auto.components.tab.bar.QuickLaunchButton.chatNotOnWindows',
        'No chat on Windows yet'
      )
    case 'too-old':
      return t(
        'auto.components.tab.bar.QuickLaunchButton.chatUpdateRequired',
        'Update CLI for chat'
      )
  }
}
