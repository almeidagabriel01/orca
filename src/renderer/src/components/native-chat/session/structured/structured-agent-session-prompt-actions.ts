import type { AgentSessionPromptResponse } from '../../../../../../shared/agent-session/requests/prompts/agent-session-question-answer'
import type { StructuredPromptItem } from '../../../../../../shared/agent-session/view/structured-agent-session-message-projection'
import {
  respondToStructuredAgentSessionPrompt,
  cancelStructuredAgentSessionPrompt
} from '../../prompts/structured-agent-session-prompt-response'
import type {
  StructuredAgentSessionAction,
  StructuredAgentSessionMutate
} from './writes/use-structured-agent-session-mutate'
import { stopStructuredAgentSessionBackgroundTask } from './writes/use-structured-agent-session-stop'

export function structuredAgentSessionPromptActions(
  admit: () => StructuredAgentSessionAction | null,
  mutate: StructuredAgentSessionMutate
) {
  return {
    cancel: (turnId: string | undefined, prompt?: { itemId: string; expectedRevision: number }) =>
      cancelStructuredAgentSessionPrompt(admit(), turnId, prompt),
    stopBackgroundTask: (taskId?: string) =>
      stopStructuredAgentSessionBackgroundTask(mutate, taskId),
    respond: (item: StructuredPromptItem, response: AgentSessionPromptResponse) =>
      respondToStructuredAgentSessionPrompt({ item, response, action: admit() })
  }
}
