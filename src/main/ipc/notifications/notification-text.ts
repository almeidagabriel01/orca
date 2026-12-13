import { formatAgentTypeLabel } from '../../../shared/agent-status/presentation/agent-type-label'
import { sliceAtCodeUnitLimit } from '../../../shared/text/surrogate-safe-text-slice'

export type NotificationTranslator = (key: string, fallback: string) => string

// Fill after translating: headless, pre-init and wrapped translators only map keys to templates.
export function fillNotificationPlaceholders(
  template: string,
  values: Record<string, string | undefined>
): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (placeholder, name: string) => {
    const value = Object.hasOwn(values, name) ? values[name] : undefined
    return value !== undefined ? value : placeholder
  })
}

export function normalizeNotificationText(
  value: string | null | undefined,
  maxLength: number
): string {
  const normalized = value?.replace(/\s+/g, ' ').trim() ?? ''
  return normalized.length <= maxLength
    ? normalized
    : `${sliceAtCodeUnitLimit(normalized, maxLength - 1)}…`
}

export const NOTIFICATION_AGENT_LABEL_MAX_LENGTH = 40

export function formatNotificationAgentLabel(agentType: string | null | undefined): string {
  return formatAgentTypeLabel(
    normalizeNotificationText(agentType, NOTIFICATION_AGENT_LABEL_MAX_LENGTH)
  )
}
