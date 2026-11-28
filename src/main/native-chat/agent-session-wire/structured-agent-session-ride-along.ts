// What rides ahead of a person's words, once: the host's turn context, then unread automation results.
// Ahead of all that, what this message alone needs said, on every send of a person's message.
// First of all, once, the chat so far when the chat just moved to another agent.
// A side chat's turn also carries its parent's newer messages, once each.

import { readFile } from 'node:fs/promises'
import {
  AGENT_JOURNAL_THREAD_SCOPE,
  type AgentJournalMessageItem,
  type AgentJournalSubmission
} from '../../../shared/agent-session/journal/agent-session-journal-types'
import {
  agentSessionSendCarriesStoppedHistory,
  agentSessionSendDeliversStoppedHistory,
  isPromptCommand
} from '../../../shared/agent-session/lifecycle/stopping/agent-session-stopped-history'
import type { AgentJournalTurnScope } from '../../../shared/agent-session/journal/agent-session-journal-turn-scope'
import type { AgentSessionHandoverContext } from './host/structured-agent-session-host-types'
import { agentSessionInstructionsContext } from '../../runtime/agent-session/records/agent-session-instructions-receipt'
import type { AutomationResultNote } from '../../../shared/bots/bot-automation-result-note'
import {
  automationResultsRideAlong,
  carriedAutomationResults,
  markAutomationResultsRead,
  sendCarriesRideAlong,
  withRideAlong
} from './structured-agent-session-automation-results'
import type { SideChatParentRead } from './structured-agent-session-side-chat-parent'

export type StructuredAgentSessionRideAlong = {
  /** Claims what rides, after the pending write. A fresh agent started for this send reads the host's
   *  context again, so it never gets what its start already gave it. */
  claim: (fence: number, turnScope: AgentJournalTurnScope) => Promise<void>
  outgoing: (sent: AgentJournalMessageItem) => AgentJournalMessageItem
  /** The agent took the turn: the host's context is given, and its row is written. */
  taken: (fence: number) => Promise<void>
}

// Synchronous to the pending write: a yield before it lets the loop hand over a settled send again.
export function structuredAgentSessionRideAlong(
  ctx: Pick<AgentSessionHandoverContext, 'sessionId' | 'journal' | 'turnContext'> &
    Partial<Pick<AgentSessionHandoverContext, 'record' | 'recordRanOptions' | 'sideChatParent'>>,
  submission: AgentJournalSubmission,
  body: AgentJournalMessageItem
): StructuredAgentSessionRideAlong {
  // Every message that starts a turn names it, attachments or not; the plan rides only on some.
  const readPlan = (scope: AgentJournalTurnScope) => {
    if (scope.kind === 'thread') {
      ctx.turnContext?.handedOver?.(ctx.sessionId, body)
    }
    if (!ctx.turnContext || scope.kind !== 'thread') {
      return Promise.resolve(null)
    }
    carried = sendCarriesRideAlong(scope, submission, body)
    if (carried) {
      return ctx.turnContext.plan(ctx.sessionId, body, held, submission.clientMessageId)
    }
    // A command must open the prompt; the update waits for the next turn it can go ahead of.
    return isPromptCommand(body)
      ? Promise.resolve(null)
      : (ctx.turnContext.launchUpdate?.(ctx.sessionId, held) ?? Promise.resolve(null))
  }
  // Whether the whole ride-along goes with this send; otherwise only a launch update, kept apart from
  // the message's own blocks.
  let carried = false
  let plan: Awaited<ReturnType<typeof readPlan>> = null
  let results: AutomationResultNote[] = []
  let mentions: string | null = null
  /** The provider context the plan was read against; its receipt lands only in that one. */
  let context: string | null = null
  let held: string | null | undefined
  let handoff: { switchId: string; text: string } | null = null
  let parent: SideChatParentRead | null = null
  return {
    claim: async (fence, scope) => {
      const record = ctx.record?.()
      context = record ? agentSessionInstructionsContext(record) : null
      held = record ? (record.instructionsKey ?? null) : undefined
      const pending =
        scope.kind === 'thread' && !isPromptCommand(body) ? record?.pendingHandoff : undefined
      const [read, named, handedOff, parentRead] = await Promise.all([
        readPlan(scope),
        agentSessionSendDeliversStoppedHistory(submission, body)
          ? ctx.turnContext?.mentions?.(ctx.sessionId, body).catch(() => null)
          : null,
        // A swept snapshot leaves the agent without the earlier chat; the send still goes.
        pending ? readFile(pending.promptPath, 'utf8').catch(() => null) : null,
        record && scope.kind === 'thread' && !isPromptCommand(body)
          ? (ctx.sideChatParent?.read(record) ?? null)
          : null
      ])
      parent = parentRead
      handoff = pending && handedOff ? { switchId: pending.operationId, text: handedOff } : null
      plan = read
      mentions = named ?? null
      results = await carriedAutomationResults(ctx.journal, scope, submission, body)
      await markAutomationResultsRead(ctx.journal, results, submission.clientMessageId, fence)
    },
    outgoing: (sent) => {
      // A plan may only vouch for what the launch gave, with nothing to say.
      const text = plan?.text || null
      const own =
        carried || !text
          ? withRideAlong(sent, [...(text ? [text] : []), ...automationResultsRideAlong(results)])
          : { ...sent, blocks: [{ type: 'text' as const, text }, ...sent.blocks] }
      return [parent?.text, mentions, handoff?.text].reduce<AgentJournalMessageItem>(
        (item, part) =>
          !part
            ? item
            : agentSessionSendCarriesStoppedHistory(item)
              ? withRideAlong(item, [part])
              : { ...item, blocks: [{ type: 'text' as const, text: part }, ...item.blocks] },
        own
      )
    },
    taken: async (fence) => {
      if (handoff) {
        await ctx.recordRanOptions?.handoffGiven?.(handoff.switchId)
      }
      if (parent) {
        await ctx.sideChatParent?.delivered(ctx.sessionId, parent.through)
      }
      const writeReceipt = ctx.recordRanOptions?.instructions
      if (!plan) {
        return
      }
      const key = plan.instructionsKey
      // At least once: a crash before this write sends them again, which is harmless.
      const instructionsRecorded =
        key !== undefined && context !== null && writeReceipt
          ? await writeReceipt(key, context)
          : false
      plan.given({ instructionsRecorded })
      if (!plan.note) {
        return
      }
      await ctx.journal.appendItem(
        {
          provider: 'orca',
          clientMessageId: `turn-context:${submission.clientMessageId}`
        },
        plan.note,
        { fence, turnScope: AGENT_JOURNAL_THREAD_SCOPE }
      )
    }
  }
}
