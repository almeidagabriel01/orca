import { isCloudChatAgent } from '#shared/agent-launch/cloud/cloud-chat-agent'
import type { CloudWorkerErrorCode } from '#shared/orchestration/workers/cloud-worker-error-codes'
import type { AgentSessionRecord } from '#shared/agent-session/lifecycle/agent-session-record'
import { getStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrchestrationDb } from '../../db/orchestration-db'
import { chatWorkerDispatches } from '../turn-stops/chat-worker-error-escalation'
import { cloudWorkerSlotsUsed } from './cloud-worker-slots'

/** This host's own settings: whether its chats may start cloud workers, and how many each. */
export type CloudWorkerSettings = {
  /** For chats whose own switch nobody has touched, a bot's included. */
  cloudWorkersEnabled(): boolean
  cloudWorkersPerChat(): number
}

export type CloudWorkerBlock = { code: CloudWorkerErrorCode; message: string }

/** Why this chat's agent may not start cloud workers at all, whatever the task; null when it may.
 *  The chat's own switch wins over the host's setting in both directions. */
export function cloudWorkersBlock(
  chat: Pick<AgentSessionRecord, 'sessionId' | 'provider' | 'cloudWorkers' | 'options'>,
  enabledByDefault: boolean,
  db: OrchestrationDb | null
): CloudWorkerBlock | null {
  if (isCloudChatAgent(chat.provider) || (db && chatWorkerDispatches(chat.sessionId, db).length)) {
    return {
      code: 'cloud_worker_nested',
      message: "A worker can't start cloud workers. Do this part of the task yourself."
    }
  }
  if ((chat.cloudWorkers ?? (enabledByDefault ? 'on' : 'off')) === 'off') {
    return {
      code: 'cloud_workers_off',
      message:
        'Cloud workers are off for this chat. Only the person can turn them on, in Orca. Run the task here without --cloud.'
    }
  }
  if (chat.options?.interactionMode === 'plan') {
    return {
      code: 'cloud_worker_plan_mode',
      message:
        "This chat is in plan mode, and a cloud worker could change files. Don't start one until the person leaves plan mode."
    }
  }
  return null
}

/** The whole gate for one start. Synchronous, so the caller can insert the Dispatch with nothing in
 *  between: a switch turned off or a slot taken meanwhile is always seen. */
export function cloudWorkerStartBlock(
  settings: CloudWorkerSettings,
  db: OrchestrationDb,
  caller: { sessionId: string; orcaSessionId: string } | null | undefined
): CloudWorkerBlock | null {
  const chat = caller && getStructuredAgentSessionHost()?.deps.store.getRecord(caller.sessionId)
  if (!chat) {
    return {
      code: 'cloud_worker_needs_chat',
      message:
        '--cloud works only from an agent in an Orca chat on this computer. Run the task here without --cloud.'
    }
  }
  const block = cloudWorkersBlock(chat, settings.cloudWorkersEnabled(), db)
  if (block) {
    return block
  }
  const used = cloudWorkerSlotsUsed(db, caller.orcaSessionId)
  const limit = settings.cloudWorkersPerChat()
  return used < limit
    ? null
    : {
        code: 'cloud_worker_limit',
        message: `This chat already has ${used} cloud workers that run or may still run, and the limit is ${limit}. A cloud worker counts for 30 minutes after Stop, because the cloud can't be told to stop. Wait for one to finish, or run the task here without --cloud. Only the person can raise the limit, in Settings > Orchestration.`
      }
}
