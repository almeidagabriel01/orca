import type { AgentSessionContinuedTo } from '../../../../shared/agent-session/lifecycle/records/agent-session-continued-to'
import type { StructuredAgentSessionHostDeps } from './structured-agent-session-host-types'

type MarkContext = {
  deps: Pick<StructuredAgentSessionHostDeps, 'store'>
  serialize: <T>(id: string, task: () => Promise<T>) => Promise<T>
  conversation: (id: string) => Promise<unknown>
  publishStatus: (id: string) => void
}

/** Saved on the chat so every device reads it as handed off to another host. */
export function markStructuredSessionContinuedTo(context: () => MarkContext) {
  return async (sessionId: string, continuedTo: AgentSessionContinuedTo): Promise<void> => {
    await context().conversation(sessionId)
    return context().serialize(sessionId, async () => {
      const { deps, publishStatus } = context()
      await deps.store.updateRecord(sessionId, { kind: 'continued-to', continuedTo })
      publishStatus(sessionId)
    })
  }
}
