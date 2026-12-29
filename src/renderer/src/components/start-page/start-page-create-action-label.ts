import type { Translate } from '@/i18n/use-translate'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import type { TuiAgent } from '#shared/agent-launch/catalog/tui-agent'

export function createActionLabel(
  createsWorkspace: boolean,
  agent: TuiAgent | null,
  hasTask: boolean,
  t: Translate
): string {
  if (createsWorkspace) {
    return t('startPage.createWorkspace', 'Create workspace')
  }
  if (agent === null) {
    return t('startPage.openTerminal', 'Open terminal')
  }
  return hasTask
    ? t('startPage.send', 'Send')
    : t('startPage.openAgent', 'Open {{agent}}', { agent: getAgentLabel(agent) })
}
