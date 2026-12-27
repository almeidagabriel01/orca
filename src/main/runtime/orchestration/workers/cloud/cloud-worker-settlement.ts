import { cloudChatProvider } from '#shared/agent-launch/cloud/cloud-chat-agent'
import type { CloudResultOutcome } from '#shared/agent-launch/cloud/cloud-run-contract'
import {
  readCloudChatThread,
  type CloudChatThreadFacts
} from '../../../../cloud-chat/launch/cloud-chat-thread-lookup'
import { getStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrchestrationDb } from '../../db/orchestration-db'
import type { DispatchContextRow } from '../../db/orchestration-records'
import { shortHash } from '../../db/messages/short-hash'
import { reconcileLifecycleMessage } from '../lifecycle/lifecycle-reconciliation'
import { workerReportSettings } from '../reports/dispatch-message-binding'
import { dispatchReportMailbox } from '../reports/dispatch-report-mailbox'
import { chatWorkerDispatches } from '../turn-stops/chat-worker-error-escalation'
import { observeWorker, type WorkerRest } from '../turn-stops/worker-presence-report'
import type { WorkerTurnStopReportDeps } from '../turn-stops/worker-turn-stop-report'
import { frameCloudText } from './cloud-text-frame'
import type { CloudWorker } from './cloud-worker'
import {
  cloudWordsSinceLastMessage,
  readCloudWorkerResult,
  type CloudWorkerResult
} from './cloud-worker-result'

type EndedCloudTurn = {
  dispatch: DispatchContextRow
  from: string
  cloud: CloudWorker
  sessionId: string
  turnId: string
  /** What the turn-stop reporter saw as the turn ended. */
  facts: Omit<WorkerRest, 'from' | 'reason'>
}

/** What a cloud worker's ended turn means. `rest` says how the usual stop report should read. */
type CloudWorkerTurn =
  | { kind: 'done' | 'question'; report: string; url: string | null }
  | {
      kind: 'rest'
      rest: Partial<Pick<WorkerRest, 'reason' | 'reportedFailure' | 'lastOutput'>>
      unread?: true
    }

async function readCloudWorkerTurn(sessionId: string): Promise<CloudWorkerTurn> {
  const host = getStructuredAgentSessionHost()
  if (!host) {
    return { kind: 'rest', rest: {}, unread: true }
  }
  const reads = await host.journalReads(sessionId)
  const said = cloudWordsSinceLastMessage()
  await reads.visitItems({ kinds: ['message'] }, (_id, _sequence, body) => said.add(body))
  const turn = cloudWorkerTurn(
    readCloudWorkerResult(said.words),
    await readCloudChatThread(host, sessionId)
  )
  // The chat's status summary can lag behind its journal.
  const lastOutput = said.words.at(-1)
  return turn.kind === 'rest' && lastOutput ? { ...turn, rest: { lastOutput, ...turn.rest } } : turn
}

function cloudWorkerTurn(
  result: CloudWorkerResult | null,
  thread: CloudChatThreadFacts & { result?: CloudResultOutcome | null }
): CloudWorkerTurn {
  // Only the vendor's page takes this answer, so a message from the coordinator would not help.
  if (thread.end === 'question') {
    return { kind: 'rest', rest: { reason: 'needs-input' } }
  }
  // Null: what this turn read holds only the `RESULT:` of an earlier message, lost to a crash.
  if (!result || thread.result === null) {
    // A session that has not got to the message yet may still wait on its question.
    return { kind: 'rest', rest: {}, ...(thread.end === 'unread' ? { unread: true } : {}) }
  }
  const { outcome, report } = result
  // Only `done` ends the work: after a failure the coordinator may still tell it how to go on.
  return outcome === 'failed'
    ? {
        kind: 'rest',
        rest: { reason: 'errored', reportedFailure: true, lastOutput: report }
      }
    : { kind: outcome, report, url: thread.url }
}

type ReportedCloudTurn = Exclude<CloudWorkerTurn, { kind: 'rest' }>

function reportBody(opening: string, { report, url }: ReportedCloudTurn): string {
  return [opening, ...(url ? [`Session: ${url}`] : []), frameCloudText(report)].join('\n')
}

/** Records the question in its worker's name, as `ask` does, so its reminder and `reply --id` work.
 *  One id per turn, so a turn never asks twice. */
function askForCloudWorker(
  db: OrchestrationDb,
  { dispatch, from, turnId, cloud }: EndedCloudTurn,
  turn: ReportedCloudTurn,
  deps: Pick<WorkerTurnStopReportDeps, 'notify'>
): void {
  const id = `msg_cloud_ask_${shortHash([dispatch.id, turnId])}`
  if (db.inbox.getMessageById(id)) {
    return
  }
  // It moved on from what it asked before.
  db.questions.closeQuestionsForDispatch(dispatch.id)
  const { message } = db.questions.createQuestion({
    id,
    runId: dispatch.run_id,
    dispatchId: dispatch.id,
    askerHandle: from,
    question: reportBody(
      `A ${cloudChatProvider(cloud.agent).label} worker stopped to ask a question, and goes on once it is answered. If the decision is your owner's, take it to them.`,
      turn
    ),
    to: dispatchReportMailbox(db, dispatch)
  })
  deps.notify(message.to_handle, message.type)
}

/** Closes the Dispatch with the report, as a worker's own `worker_done` does: a cloud worker cannot
 *  reach Orca, so its host sends it. One id per turn, so a turn never reports twice. */
function settleCloudWorker(
  db: OrchestrationDb,
  { dispatch, from, turnId, cloud }: EndedCloudTurn,
  turn: ReportedCloudTurn,
  deps: Pick<WorkerTurnStopReportDeps, 'notify'>
): void {
  const id = `msg_cloud_${shortHash([dispatch.id, turnId])}`
  // A stop in flight settles the Dispatch itself.
  if (
    db.inbox.getMessageById(id) ||
    db.workerDispatches.getWorkerDispatch(dispatch.id)?.state === 'stopping'
  ) {
    return
  }
  const message = db.messages.commitMessageMutation(() => {
    const inserted = db.messages.insertMessage({
      id,
      runId: dispatch.run_id,
      from,
      to: dispatchReportMailbox(db, dispatch),
      subject: 'Cloud worker finished',
      body: reportBody(
        `A ${cloudChatProvider(cloud.agent).label} worker finished its work, which started from ${cloud.commit}. Nothing it changed was applied here.`,
        turn
      ),
      type: 'worker_done',
      payload: JSON.stringify({
        taskId: dispatch.task_id,
        dispatchId: dispatch.id,
        outcome: 'succeeded'
      }),
      senderPaneKey: dispatch.assignee_pane_key ?? undefined,
      senderDispatchId: dispatch.id,
      workerSettings: workerReportSettings(db, 'worker_done', dispatch.id)
    })
    reconcileLifecycleMessage(db, inserted)
    return db.inbox.getMessageById(id) ?? inserted
  })
  deps.notify(message.to_handle, message.type)
}

/** Ends a cloud worker's turn: its report closes the Dispatch, and anything else is a rest like any
 *  worker's. `current` is false once the chat moved on while the turn was read. */
export async function reportCloudWorkerTurn(
  db: OrchestrationDb,
  ended: EndedCloudTurn,
  current: () => boolean,
  deps: WorkerTurnStopReportDeps
): Promise<void> {
  const { dispatch, from, sessionId, turnId, facts } = ended
  try {
    const turn = await readCloudWorkerTurn(sessionId).catch((error: unknown): CloudWorkerTurn => {
      console.warn('[orchestration] could not read a cloud worker turn', error)
      return { kind: 'rest', rest: {}, unread: true }
    })
    const open = chatWorkerDispatches(sessionId, db).some((row) => row.dispatch.id === dispatch.id)
    if (!open || !current()) {
      return
    }
    if (turn.kind === 'done') {
      settleCloudWorker(db, ended, turn, deps)
      return
    }
    if (turn.kind === 'question') {
      askForCloudWorker(db, ended, turn, deps)
    } else if (turn.kind === 'rest' && !turn.unread) {
      // It went on without the answer; a question left open would hold back what this turn says.
      db.questions.closeQuestionsForDispatch(dispatch.id)
    }
    const key = `turn:${turnId}`
    const rest: WorkerRest = {
      from,
      reason: 'finished',
      ...facts,
      ...(turn.kind === 'rest' ? turn.rest : {})
    }
    const observed = { presence: 'at-rest', fence: key, legacyStopKey: key, rest } as const
    observeWorker(db, { kind: 'local', dispatch }, observed, deps)
  } catch (error) {
    console.warn('[orchestration] cloud worker report failed', error)
  }
}
