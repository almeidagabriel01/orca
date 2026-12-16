import os from 'node:os'
import { runProcess } from '@orca/process-host'
import type { HeavyQueueAction } from '../../shared/rpc-contract/diagnostics-params'
import { isNativeQueuePid, nativeQueuePid } from '../../shared/job-scheduler/queue-job-types'
import { peekQueueService } from '../job-scheduler/queue-instance'
import { findHeavyQueueScript, sampleHeavyCommandQueue } from './host-heavy-command-queue'

type PidAction = Exclude<HeavyQueueAction, { action: 'slots' | 'priority-set' | 'priority-clear' }>

// Above the script's own wait for the Orca queue (moveTimeoutS, 60 s), so its message arrives.
const ACTION_TIMEOUT_MS = 75_000
const MAX_ERROR_CHARS = 300

export function heavyQueueActionArgs(action: HeavyQueueAction): string[] {
  switch (action.action) {
    case 'move':
      return ['move', String(action.pid), action.to]
    case 'move-to':
      return ['move', String(action.pid), 'to', String(action.position)]
    case 'priority-set':
      return ['priority', 'set', action.project, ...(action.pauseOthers ? ['--pause-others'] : [])]
    case 'priority-clear':
      return ['priority', 'clear', action.project]
    case 'run-now':
      return ['run-now', String(action.pid), ...(action.extra ? ['--extra'] : [])]
    case 'cancel':
      return ['cancel', String(action.pid)]
    case 'stop':
      return ['stop', String(action.pid)]
    case 'pause':
      return ['pause', String(action.pid)]
    case 'resume':
      return ['resume', String(action.pid)]
    case 'slots':
      return ['slots', String(action.slots)]
    case 'move-host':
      return ['move-host', String(action.pid), action.peer, action.cwd]
  }
}

export function supportsHeavyQueueControls(platform: NodeJS.Platform): boolean {
  return platform === 'linux' || platform === 'darwin'
}

/** Os mesmos controles, para uma linha da fila nativa. */
function runNativeQueueAction(action: PidAction): void {
  const service = peekQueueService()
  const id = service?.list().find((job) => nativeQueuePid(job.seq) === action.pid)?.id
  const done =
    !service || !id
      ? false
      : action.action === 'move'
        ? service.move(id, action.to)
        : action.action === 'move-to'
          ? service.move(id, action.position - 1)
          : action.action === 'run-now'
            ? service.runNow(id)
            : (action.action === 'cancel' || action.action === 'stop') && service.cancel(id)
  if (!done) {
    throw new Error('heavy_queue_action_failed')
  }
}

/** Runs one control through the host's own script; rejects with its message when it refuses. */
export async function runHeavyQueueAction(action: HeavyQueueAction): Promise<void> {
  if ('pid' in action && isNativeQueuePid(action.pid)) {
    runNativeQueueAction(action)
    return
  }
  const script = supportsHeavyQueueControls(process.platform)
    ? await findHeavyQueueScript(os.homedir(), process.env.PATH)
    : null
  if (!script) {
    throw new Error('heavy_queue_unavailable')
  }
  if (action.action === 'move-host') {
    const queue = await sampleHeavyCommandQueue()
    if (!queue?.peers?.some((peer) => peer.alias === action.peer)) {
      throw new Error('heavy_queue_unknown_peer')
    }
  }
  const result = await runProcess({
    program: script,
    args: heavyQueueActionArgs(action),
    timeoutMs: ACTION_TIMEOUT_MS,
    maxOutputBytes: 64 * 1024
  })
  // The next Resource Manager poll reads the queue again instead of a cached one.
  sampleHeavyCommandQueue.invalidate()
  if (result.timedOut) {
    throw new Error('The queue did not answer in 75 s; check the order before trying again.')
  }
  if (result.code !== 0) {
    throw new Error(result.stderr.trim().slice(0, MAX_ERROR_CHARS) || 'heavy_queue_action_failed')
  }
}
