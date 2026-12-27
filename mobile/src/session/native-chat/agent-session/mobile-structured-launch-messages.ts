import { translate } from '../../../i18n/mobile-i18n'
import { sayMobileAgentSessionFailure } from './agent-session-failure-copy'
import {
  readAgentSessionWslOffline,
  wslOfflineSentence
} from '../../../../../src/shared/agent-session/failures/agent-session-wsl-offline'
import type { AgentSessionRefusalReference } from '../../../../../src/shared/agent-session/failures/agent-session-wire-refusals'
import { formatAgentTypeLabel } from '../../../../../src/shared/agent-status/presentation/agent-type-label'

export const unconfirmedMessage = (agent: string): string =>
  translate(
    'chat.agentSession.launchUnconfirmed',
    'The {{agent}} chat result could not be confirmed.',
    { agent: formatAgentTypeLabel(agent) }
  )

export const failedMessage = (agent: string): string =>
  translate('chat.agentSession.launchFailed', 'Could not open {{agent}} chat.', {
    agent: formatAgentTypeLabel(agent)
  })

/** Why a chat in an offline WSL project was refused; null for any other refusal. */
export function offlineRefusalMessage(
  refusal: AgentSessionRefusalReference | undefined
): string | null {
  const details = refusal?.details
  return details && 'wslOffline' in details
    ? wslOfflineSentence(
        readAgentSessionWslOffline(details.wslOffline),
        sayMobileAgentSessionFailure
      )
    : null
}
