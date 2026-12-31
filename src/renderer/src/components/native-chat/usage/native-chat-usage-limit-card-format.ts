import { copyClipboardText } from '@/lib/clipboard/copy-clipboard-text'
import type { Translate } from '@/i18n/use-translate'
import { getIntlLocaleForCopy, systemHourCycle } from '@/i18n/i18n'
import type { NativeChatTextBlock } from '#shared/native-chat/native-chat-types'
import { formatUsageLimitResetClock } from '#shared/agent-session/failures/agent-session-usage-limit'
import { usageLimitNoticeCopyText } from './native-chat-usage-limit-copy-text'

export async function copyUsageLimitError(
  block: NativeChatTextBlock,
  summary: string,
  detail: string | undefined,
  t: Translate
): Promise<void> {
  const text = usageLimitNoticeCopyText(block, summary, detail, t)
  await copyClipboardText({
    text,
    failureMessage: t(
      'components.native-chat.usageLimitActions.copyFailed',
      "Couldn't copy the error."
    )
  })
}

export function formatCardClock(at: number, copyKey: string, short = false): string {
  const locale = getIntlLocaleForCopy(copyKey)
  return formatUsageLimitResetClock(at, undefined, locale, {
    hour24: locale.toLowerCase().startsWith('zh') && systemHourCycle !== 'h12',
    short
  })
}
