// Moves a chat to the account a queued message was sent with, before the message is handed over.

import { isCloudChatAgent } from '#shared/agent-launch/cloud/cloud-chat-agent'
import {
  targetMovesAccount,
  withoutHostAccount
} from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-shown-account'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalSubmission } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { chatAccountSpent } from '../../../claude-accounts/selection/claude-chat-account-choice'
import { agentSessionAgentSwitchId } from '../../../runtime/agent-session/records/agent-session-agent-switch-record'
import { limitedAccountPicks } from '../delivery/structured-agent-session-limited-account'
import { resettleOpenStructuredAgentSessionConversation } from '../host/structured-agent-session-conversation-open'
import type { StructuredAgentSessionHostSession } from '../host/structured-agent-session-host-types'
import { agentSwitchMarker } from './structured-agent-session-agent-switch-handoff'
import {
  sessionOwesWorkForProviderSwitch,
  type ProviderSwitchHostContext
} from './structured-agent-session-provider-switch-commit'
import { failSwitch } from './structured-agent-session-queued-target-resolution'
import { flushPendingModelChange } from './structured-agent-session-target-selection'
import { agentSwitchAccountProblem } from './structured-agent-session-switch-account-problem'

/** The message is for the agent the chat runs: only its account may have to change first. */
export async function keepAgentOnQueuedAccount(
  ctx: ProviderSwitchHostContext,
  sessionId: string,
  session: StructuredAgentSessionHostSession,
  submission: AgentJournalSubmission,
  record: AgentSessionRecord
): Promise<'ready' | 'stop' | 'continue'> {
  const moved = await moveToQueuedAccount(ctx, sessionId, session, submission)
  if (moved === 'ready') {
    const clientDelivery = { subscribers: { publish: ctx.publish } }
    await flushPendingModelChange({ ...ctx, clientDelivery }, sessionId, session, record)
  }
  return moved
}

async function moveToQueuedAccount(
  ctx: ProviderSwitchHostContext,
  sessionId: string,
  session: StructuredAgentSessionHostSession,
  submission: AgentJournalSubmission
): Promise<'ready' | 'stop' | 'continue'> {
  const { store } = ctx.deps
  const target = submission.targetSelection
  if (!target || !targetMovesAccount(store.getRecord(sessionId), target)) {
    return 'ready'
  }
  if (!session.child && store.getRecord(sessionId)?.lease.unreconciled && ctx.reconcileLeases) {
    await ctx.reconcileLeases(sessionId)
    await resettleOpenStructuredAgentSessionConversation(ctx.deps, sessionId, session)
    const first = (await session.journal.reads.input({ kind: 'first-queued' })).submission
    if (first?.clientMessageId !== submission.clientMessageId) {
      return 'continue'
    }
  }
  if (await sessionOwesWorkForProviderSwitch(ctx, sessionId, session)) {
    return 'stop'
  }
  const before = store.getRecord(sessionId)
  if (!before) {
    return 'stop'
  }
  const accountChoice = withoutHostAccount(target).accountChoice ?? null
  if (isCloudChatAgent(before.provider)) {
    return failSwitch(ctx, sessionId, session, before, submission, before.provider, 'noAccount')
  }
  if (accountChoice) {
    const launchHome = ctx.deps.launchAccountHome
    const cause = (await agentSwitchAccountProblem(before, target.agent, accountChoice, launchHome))
      ? 'noAccount'
      : chatAccountSpent(target.agent, accountChoice)
        ? 'limited'
        : undefined
    if (cause) {
      return failSwitch(ctx, sessionId, session, before, submission, before.provider, cause)
    }
  }
  if ((await limitedAccountPicks(ctx, before, session.journal, [target])).size > 0) {
    return failSwitch(ctx, sessionId, session, before, submission, before.provider, 'limited')
  }
  if (session.child) {
    await ctx.stopAgent(sessionId, { cause: 'evict', evictedBy: 'agent-switch', resting: true })
  }
  const record = store.isSessionUnreadable?.(sessionId) ? null : store.getRecord(sessionId)
  if (
    !record ||
    session.child !== null ||
    record.lease.ownerProcess !== null ||
    record.lease.claimStatus !== 'released' ||
    record.rewind?.phase === 'prepared' ||
    record.rewind?.phase === 'provider-succeeded' ||
    (await sessionOwesWorkForProviderSwitch(ctx, sessionId, session))
  ) {
    return 'stop'
  }
  const switchId = agentSessionAgentSwitchId('queued-account', submission.clientMessageId)
  const change = {
    switchId,
    kind: 'account' as const,
    provider: record.provider,
    accountChoice,
    now: ctx.now()
  }
  await store.updateRecord(sessionId, { kind: 'move-queued-account', change })
  await session.journal.write({
    kind: 'item',
    identity: { provider: 'orca', clientMessageId: `agent-switch:${switchId}` },
    body: agentSwitchMarker(record, change, null),
    options: { fence: record.lease.runtimeFence, turnScope: AGENT_JOURNAL_THREAD_SCOPE }
  })
  ctx.publish(sessionId, session.journal)
  ctx.publishWorkChanged(sessionId)
  return 'ready'
}
