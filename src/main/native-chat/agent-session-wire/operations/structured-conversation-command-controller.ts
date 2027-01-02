import { watchChatSwitchSend } from '../../../telemetry/native-chat-switch-outcome'
import {
  refuse,
  refuseUnclassified
} from '#shared/agent-session/failures/agent-session-wire-refusals'
import type { StructuredSendAnswer } from '../../agent-session-journal/submissions/journal-mail-observation'
import { conversationCommandInFlight } from './structured-conversation-command-admission'
import { sendStructuredAgentSessionTurn } from './structured-agent-session-host-mutations'
import {
  runStructuredConversationCommand,
  type ConversationCommandParams
} from './structured-conversation-command'
import { runStructuredCompaction } from './structured-conversation-compaction'
import type { StructuredAgentSessionMutationContext } from './structured-agent-session-mutation-context'
import type { StructuredAgentSessionCaller } from '../host/structured-agent-session-host-types'
import type { StructuredAgentSessionHost } from '../host/structured-agent-session-host'
import { usageLimitContinueMutation } from '../recovery/structured-agent-session-usage-limit-continue-message'
import {
  runStructuredAgentSessionAgentSwitch,
  type AgentSwitchParams
} from './structured-agent-session-agent-switch'
import { prepareAgentSwitchHandoff } from './structured-agent-session-agent-switch-handoff'

const sendKey = (sessionId: string, operationId: string) => JSON.stringify([sessionId, operationId])

export class StructuredConversationCommandController {
  /** Clear changes send context; compaction instead queues ahead of later sends. */
  readonly pending = new Map<string, { key: string; count: number }>()
  /** Counted, as a retry can run under the same id. */
  private readonly heldSends = new Map<string, number>()
  /** In memory, as a copy still on its way cannot outlive this host's connections. */
  private readonly closedSends = new Set<string>()
  constructor(
    private readonly context: () => StructuredAgentSessionMutationContext,
    private readonly host: Pick<
      StructuredAgentSessionHost,
      'waitForSendSettlement' | 'continuationContext'
    > & {
      reads: Pick<StructuredAgentSessionHost['reads'], 'sendAnswer'>
    },
    private readonly refreshHistory: (sessionId: string) => Promise<void>
  ) {}
  /** Refuse only first-run sends during clear; recorded IDs still replay their answers. */
  send = async (
    caller: StructuredAgentSessionCaller,
    params: Parameters<typeof sendStructuredAgentSessionTurn>[2]
  ): ReturnType<typeof sendStructuredAgentSessionTurn> => {
    const { sessionId, clientOperationId } = params.envelope
    const key = sendKey(sessionId, clientOperationId)
    if (this.closedSends.has(key)) {
      return {
        ok: false,
        refusal: refuse(
          'agent_session_operation_invalid',
          { reason: 'operationRefusedEarlier' },
          'Operation was already refused.'
        )
      }
    }
    this.heldSends.set(key, (this.heldSends.get(key) ?? 0) + 1)
    try {
      // A continuation is bound to the launch that a refresh would retire.
      const refreshes =
        !params.body.command && !params.continuation && !params.expectedContinuationLaunch
      return await watchChatSwitchSend(
        () => this.context().deps.store.getRecord(sessionId),
        caller,
        params,
        (asked) =>
          sendStructuredAgentSessionTurn(this.context(), caller, params, {
            clearInFlight: this.pending.has(sessionId),
            asked,
            ...(refreshes ? { refreshHistory: () => this.refreshHistory(sessionId) } : {})
          })
      )
    } finally {
      const left = (this.heldSends.get(key) ?? 0) - 1
      if (left > 0) {
        this.heldSends.set(key, left)
      } else {
        this.heldSends.delete(key)
      }
    }
  }

  /** Closes a send this host never took; one still running may have recorded nothing yet. */
  closeLostSend = async (sessionId: string, operationId: string): Promise<StructuredSendAnswer> => {
    const key = sendKey(sessionId, operationId)
    if (this.heldSends.has(key)) {
      return { kind: 'unreadable' }
    }
    // Closed before the read, so a copy that arrives during it cannot be taken.
    this.closedSends.add(key)
    let absent = false
    try {
      const answer = await this.host.reads.sendAnswer(sessionId, operationId)
      absent = answer.kind === 'absent'
      return answer
    } finally {
      if (!absent) {
        this.closedSends.delete(key)
      }
    }
  }

  run = (caller: StructuredAgentSessionCaller, params: ConversationCommandParams) => {
    if (params.command === 'compact') {
      return runStructuredCompaction(this.context(), this.host, caller, params, {
        clearInFlight: this.pending.has(params.envelope.sessionId)
      })
    }
    return (
      this.exclusive(caller, params.envelope, () =>
        runStructuredConversationCommand(this.context(), caller, params)
      ) ?? Promise.resolve({ ok: false as const, refusal: conversationCommandInFlight() })
    )
  }

  switchAgent = async (caller: StructuredAgentSessionCaller, params: AgentSwitchParams) => {
    const { sessionId } = params.envelope
    const switched = await this.exclusive(caller, params.envelope, async () => {
      // A handoff that can't be read refuses: the other agent must not start without the chat.
      const handoff = await prepareAgentSwitchHandoff(
        this.context(),
        this.host,
        sessionId,
        params.target
      ).catch((error: unknown) => {
        this.context().deps.logger.warn('agent switch handoff failed', {
          scope: 'agent-switch',
          sessionId,
          error
        })
        return undefined
      })
      if (handoff === undefined) {
        return {
          result: {
            ok: false as const,
            refusal: refuseUnclassified(
              'agent_session_operation_invalid',
              "Orca couldn't gather this chat for the other agent. Nothing changed; try again."
            )
          },
          cut: null
        }
      }
      return runStructuredAgentSessionAgentSwitch(this.context(), caller, params, handoff)
    })
    if (!switched) {
      return { ok: false as const, refusal: conversationCommandInFlight() }
    }
    const { result, cut } = switched
    const fence = this.context().deps.store.getRecord(sessionId)?.lease.runtimeFence
    if (!result.ok || !cut || fence === undefined) {
      return result
    }
    // Sent after leaving pending, which refuses first-run sends; the switch withdrew the sweep's.
    try {
      const sent = await this.send(
        { callerKey: 'trusted-local:usage-limit-continue' },
        await usageLimitContinueMutation({
          sessionId,
          cut,
          at: this.context().now(),
          expectedRuntimeFence: fence
        })
      )
      return { ...result, value: { ...result.value, continued: sent.ok } }
    } catch (error) {
      this.context().deps.logger.warn('agent switch continue failed', {
        scope: 'agent-switch',
        sessionId,
        error
      })
      return result
    }
  }

  /** Clear and switch hold first-run sends; null when another such operation holds the chat. */
  private exclusive<T>(
    caller: StructuredAgentSessionCaller,
    envelope: AgentSwitchParams['envelope'],
    run: () => Promise<T>
  ): Promise<T> | null {
    const { sessionId } = envelope
    const key = JSON.stringify([caller.callerKey, envelope.clientOperationId])
    const pending = this.pending.get(sessionId)
    if (pending && pending.key !== key) {
      return null
    }
    const entry = pending ?? { key, count: 0 }
    entry.count++
    this.pending.set(sessionId, entry)
    return run().finally(() => {
      if (--entry.count === 0 && this.pending.get(sessionId) === entry) {
        this.pending.delete(sessionId)
      }
      // Refusals may write no row; wake drafts without waiting for an unrelated commit.
      this.context().wakeQueuedDrain?.(sessionId)
    })
  }
}
