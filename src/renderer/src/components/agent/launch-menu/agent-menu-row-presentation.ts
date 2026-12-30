import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { chatUnavailableLabel } from '@/lib/agent-session/launch/routing/chat-unavailable-label'
import type { NewTabAgentMenuRow } from '../../../../../shared/agent-launch/picker/agent-launch-picker-rows'

export { chatUnavailableLabel }

/** What a row says beside its name: why its chat can't start, or that the chat asks to install the agent. */
export function rowStatusLabel(
  row: NewTabAgentMenuRow,
  t: Translate = translate
): string | undefined {
  return row.kind === 'chat-unavailable'
    ? chatUnavailableLabel(row.reason, t)
    : row.kind === 'chat' && row.setup
      ? t('auto.components.tab.bar.QuickLaunchButton.chatInstallRequired', 'Install required')
      : undefined
}

/** An agent's chat that offers to install the agent, for surfaces that list whole agents. */
export function entrySetupLabel(
  entry: { rows: readonly NewTabAgentMenuRow[] },
  t: Translate = translate
): string | undefined {
  const row = entry.rows.find((candidate) => candidate.kind === 'chat' && candidate.setup)
  return row ? rowStatusLabel(row, t) : undefined
}

export function rowTitle(row: NewTabAgentMenuRow, label: string, t: Translate = translate): string {
  return row.kind === 'chat'
    ? t('auto.components.tab.bar.QuickLaunchButton.startChat', 'Start a chat with {{value0}}', {
        value0: label
      })
    : t(
        'auto.components.tab.bar.QuickLaunchButton.ec2adf093e',
        'Launch {{value0}} in a new terminal',
        { value0: label }
      )
}

export function rowLabel(row: NewTabAgentMenuRow, t: Translate = translate): string {
  const displayName =
    row.kind === 'chat' || row.kind === 'chat-unavailable' || row.kind === 'terminal'
      ? row.displayName
      : undefined
  const label = displayName ?? getAgentLabel(row.agent)
  return row.kind === 'cli'
    ? `${label} ${t('auto.components.tab.bar.QuickLaunchButton.cliTag', '(CLI)')}`
    : label
}

export function rowId(row: NewTabAgentMenuRow): string {
  return `${row.kind === 'chat-unavailable' ? 'chat' : row.kind}:${row.agent}`
}
