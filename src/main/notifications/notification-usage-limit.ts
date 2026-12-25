import { formatUsageLimitResetClock } from '../../shared/agent-session/failures/agent-session-usage-limit'
import type { NotificationDispatchRequest } from '../../shared/notifications/notification-settings-types'
import {
  fillNotificationPlaceholders,
  formatNotificationAgentLabel,
  NOTIFICATION_AGENT_LABEL_MAX_LENGTH,
  normalizeNotificationText
} from './notification-text'
import type { NotificationTranslator } from './agent-failure-notification-body'

export function buildUsageLimitNotificationOptions(
  args: NotificationDispatchRequest,
  translate: NotificationTranslator
): { title: string; body: string } {
  const window =
    args.usageLimitWindow === 'session'
      ? translate('notifications.usageLimit.session', '5h')
      : translate('notifications.usageLimit.weekly', 'weekly')
  const account = normalizeNotificationText(
    args.usageLimitAccount,
    NOTIFICATION_AGENT_LABEL_MAX_LENGTH
  )
  const resets = args.usageLimitResetsAt
    ? fillNotificationPlaceholders(
        translate('notifications.usageLimit.resets', 'resets {{when}}'),
        { when: formatUsageLimitResetClock(args.usageLimitResetsAt) }
      )
    : ''
  return {
    title: fillNotificationPlaceholders(
      translate('notifications.usageLimit.title', '{{provider}} {{window}} limit: {{left}}% left'),
      {
        provider: formatNotificationAgentLabel(args.usageLimitProvider),
        window,
        left: String(args.usageLimitLeftPercent ?? 0)
      }
    ),
    body: [account, resets].filter(Boolean).join(' · ')
  }
}
