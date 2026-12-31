import { BrowserWindow, ipcMain } from 'electron'
import type { IpcHandleRegistrar } from './lazy-ipc-handle-group'
import type {
  MemorySnapshot,
  SessionProcessTree
} from '../../shared/diagnostics/process-stats-types'
import type { Store } from '../persistence/loading-store/store'
import { collectHeavyCommandQueue } from '../job-scheduler/native-queue-rows'
import { collectMemorySnapshot } from '../memory/collector'
import { collectSessionProcessTree } from '../memory/session-process-tree'
import { readHeavyQueueCounts } from '../job-scheduler/host-heavy-queue-counts'
import { runHeavyQueueAction } from '../job-scheduler/host-heavy-command-queue-actions'
import {
  DiagnosticsHeavyJobMoveSourceParams,
  DiagnosticsHeavyJobTargetParams,
  DiagnosticsHeavyQueueActionParams
} from '#shared/rpc-contract/diagnostics-params'
import type {
  HeavyJobMoveSource,
  HeavyJobTargetCheck
} from '#shared/diagnostics/heavy-job-move-types'
import {
  checkHeavyJobTarget,
  createHeavyJobMoveDeps,
  describeHeavyJobForMove,
  localRepos
} from '../job-scheduler/host-heavy-job-move'
import { countHiddenBrowserPages } from '../perf-notices/hidden-browser-pages'
import { readPerfNoticeSignals } from '../perf-notices/perf-notice-signals'

import {
  assertResourceViewVisible,
  isResourceWindowVisible
} from '../window/visibility/resource-view-admission'
import type { ResourceViewAdmission } from '../../shared/diagnostics/resource-view-admission'

export function registerMemoryHandlers(store: Store, ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle(
    'memory:getSnapshot',
    (event, admission?: ResourceViewAdmission): Promise<MemorySnapshot | null> => {
      assertResourceViewVisible(event, admission)
      return admission?.resourceManagerView
        ? collectMemorySnapshot(store, collectHeavyCommandQueue).catch(() => null)
        : collectMemorySnapshot(store, collectHeavyCommandQueue)
    }
  )
  ipc.handle(
    'memory:getProcessTree',
    (
      event,
      sessionId: unknown,
      admission?: ResourceViewAdmission
    ): Promise<SessionProcessTree | null> => {
      assertResourceViewVisible(event, admission)
      if (typeof sessionId !== 'string' || !sessionId) {
        return Promise.resolve(null)
      }
      return collectSessionProcessTree(sessionId, () =>
        collectMemorySnapshot(store, collectHeavyCommandQueue)
      )
    }
  )
  ipc.handle(
    'memory:heavyQueueAction',
    (event, action: unknown, admission?: ResourceViewAdmission): Promise<void> => {
      assertResourceViewVisible(event, admission)
      return runHeavyQueueAction(DiagnosticsHeavyQueueActionParams.parse(action))
    }
  )
  // Why no admission: the run-host router reads it with the Resource Manager closed.
  ipc.handle('memory:heavyQueue', () => collectHeavyCommandQueue(store))
  const moveDeps = createHeavyJobMoveDeps(() => localRepos(store.getRepos()))
  ipc.handle(
    'memory:heavyJobMoveSource',
    (event, pid: unknown, admission?: ResourceViewAdmission): Promise<HeavyJobMoveSource> => {
      assertResourceViewVisible(event, admission)
      return describeHeavyJobForMove(
        DiagnosticsHeavyJobMoveSourceParams.parse({ pid }).pid,
        moveDeps
      )
    }
  )
  ipc.handle(
    'memory:heavyJobTargetCheck',
    (event, request: unknown, admission?: ResourceViewAdmission): Promise<HeavyJobTargetCheck> => {
      assertResourceViewVisible(event, admission)
      return checkHeavyJobTarget(DiagnosticsHeavyJobTargetParams.parse(request), moveDeps)
    }
  )
  // No admission: the renderer polls this only while the document is visible.
  ipc.handle('memory:getHeavyQueueCounts', () => readHeavyQueueCounts())
  ipc.handle('memory:readPerfNoticeSignals', () => readPerfNoticeSignals(store))
  ipc.handle('memory:countHiddenBrowserPages', (_event, hiddenForMs: unknown) =>
    countHiddenBrowserPages(typeof hiddenForMs === 'number' ? hiddenForMs : 0)
  )
  ipc.handle('memory:resourceWindowVisible', (event) =>
    isResourceWindowVisible(BrowserWindow.fromWebContents(event.sender))
  )
}
