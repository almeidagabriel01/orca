import { isNineRouterAgent } from '#shared/nine-router/nine-router-contract'
import type { TuiAgent } from '#shared/agent-launch/catalog/tui-agent'
import { isStructuredWorkerHandle } from '#shared/orchestration/workers/structured-worker-handle'
import type { OrchestrationDb } from '../../../../../orchestration/db/orchestration-db'
import {
  findHeldWorkerResourceForPane,
  recordWorkerResumeSession
} from '../../../../../orchestration/db/dispatch-context/worker-follow-up-lineage'
import type { WorkerTerminalResourceRow } from '../../../../../orchestration/terminal-authority/release/worker-terminal-ownership'
import type { AgentWorkersPart } from '../../../../../orchestration/workers/agent-workers-part'
import { orchestrationTimestampToMs } from '../output/worker-output'
import { nameCodexWorkerThread } from '../codex-worker-thread'

// Optional because callers narrow `parts.workers`; every one passes that part, which has both.
type ResumeCaptureWorkers = Pick<AgentWorkersPart, 'getExactWorkerProviderSession'> &
  Partial<Pick<AgentWorkersPart, 'getTerminalLaunch'>>

const nineRouterLaunchAgent = (agent: TuiAgent | null | undefined): TuiAgent | undefined =>
  agent && isNineRouterAgent(agent) ? agent : undefined

/** Save the terminal agent's conversation while its hook rows still name it: at its report, and before stop or release closes it. */
export function captureWorkerResumeSession(
  workers: ResumeCaptureWorkers,
  db: OrchestrationDb,
  resource: Pick<WorkerTerminalResourceRow, 'id' | 'terminal_handle'>,
  attachedAtMs: number
): void {
  if (isStructuredWorkerHandle(resource.terminal_handle)) {
    return
  }
  recordWorkerResumeSession(
    db,
    resource.id,
    workers.getExactWorkerProviderSession(resource.terminal_handle, attachedAtMs),
    nineRouterLaunchAgent(workers.getTerminalLaunch?.(resource.terminal_handle)?.agent)
  )
}

/** The worker_done edge: its Dispatch's resource and attach time, read from the settled rows. */
export function captureReportedWorkerResumeSession(
  workers: ResumeCaptureWorkers,
  db: OrchestrationDb,
  dispatchId: string
): void {
  const resource = db.workerTerminals.getWorkerTerminalResourceByOwner(dispatchId)
  const worker = db.workerDispatches.getWorkerDispatch(dispatchId)
  if (resource && worker) {
    captureWorkerResumeSession(workers, db, resource, orchestrationTimestampToMs(worker.created_at))
  }
}

/** A new turn, `/clear` or resumed session in a worker's pane: keep its newest conversation. */
export function watchMovedWorkerResumeSessions(
  workers: ResumeCaptureWorkers,
  getDb: () => OrchestrationDb | null
): (panes: readonly { paneKey: string }[]) => void {
  return (panes) => {
    const db = getDb()
    for (const { paneKey } of db ? panes : []) {
      const owner = db && findHeldWorkerResourceForPane(db, paneKey)?.owner_dispatch_id
      if (db && owner) {
        captureReportedWorkerResumeSession(workers, db, owner)
        nameCodexWorkerThread(db, owner)
      }
    }
  }
}
