import { dispatchWasWithdrawn } from '#shared/agent-session/requests/structured-agent-session-dispatch-rejection'
import { useStructuredAgentSessionStartFailureFacts } from '@/components/native-chat/messages/notices/use-structured-agent-session-start-failure-facts'
import { useStructuredAgentSessionDeliveryNotices } from '@/components/native-chat/session/structured/delivery/use-structured-agent-session-delivery-notices'
import type { useNativeChatStructuredSessionController } from './use-native-chat-structured-session-controller'

type StructuredController = ReturnType<
  typeof useNativeChatStructuredSessionController
>['controller']

export function useNativeChatStructuredFailureNotices({
  controller,
  agentLabel,
  activeAgent,
  executionHostId,
  hasReturnedQueuedMessage
}: {
  controller: StructuredController
  agentLabel: string
  activeAgent: string
  executionHostId: string
  hasReturnedQueuedMessage: boolean
}) {
  const needsFailureFacts =
    hasReturnedQueuedMessage ||
    controller.submissions.some(
      (submission) => submission.dispatchState === 'rejected' && !dispatchWasWithdrawn(submission)
    )
  const startFailures = useStructuredAgentSessionStartFailureFacts(
    controller.journalItems,
    needsFailureFacts || activeAgent === 'claude' || activeAgent === 'antigravity',
    controller.submissions
  )
  const deliveryNotices = useStructuredAgentSessionDeliveryNotices({
    ...controller,
    startFailures,
    agentName: agentLabel,
    executionHostId
  })
  return { startFailures, deliveryNotices }
}
