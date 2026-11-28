import { ipcRenderer } from 'electron'
import type {
  HeavyQueueCounts,
  MemorySnapshot,
  SessionProcessTree,
  HeavyCommandQueue
} from '../../../shared/diagnostics/process-stats-types'
import type { PreloadApi } from '../../api-types'
import type { PerfNoticeSignals } from '../../../shared/diagnostics/perf-notice-signals'

import type { ResourceViewAdmission } from '../../../shared/diagnostics/resource-view-admission'
import type { HeavyQueueAction } from '../../../shared/rpc-contract/diagnostics-params'
import type {
  HeavyJobMoveSource,
  HeavyJobTargetCheck,
  HeavyJobTargetRequest
} from '../../../shared/diagnostics/heavy-job-move-types'

export const memoryApi = {
  getSnapshot: (admission?: ResourceViewAdmission): Promise<MemorySnapshot> =>
    ipcRenderer.invoke('memory:getSnapshot', admission),
  getProcessTree: (
    sessionId: string,
    admission?: ResourceViewAdmission
  ): Promise<SessionProcessTree | null> =>
    ipcRenderer.invoke('memory:getProcessTree', sessionId, admission),
  heavyQueueAction: (action: HeavyQueueAction, admission?: ResourceViewAdmission): Promise<void> =>
    ipcRenderer.invoke('memory:heavyQueueAction', action, admission),
  heavyQueue: (): Promise<HeavyCommandQueue | null> => ipcRenderer.invoke('memory:heavyQueue'),
  heavyJobMoveSource: (
    pid: number,
    admission?: ResourceViewAdmission
  ): Promise<HeavyJobMoveSource> => ipcRenderer.invoke('memory:heavyJobMoveSource', pid, admission),
  heavyJobTargetCheck: (
    request: HeavyJobTargetRequest,
    admission?: ResourceViewAdmission
  ): Promise<HeavyJobTargetCheck> =>
    ipcRenderer.invoke('memory:heavyJobTargetCheck', request, admission),
  getHeavyQueueCounts: (): Promise<HeavyQueueCounts | null> =>
    ipcRenderer.invoke('memory:getHeavyQueueCounts'),
  getAppMemoryTotal: (): Promise<number> => ipcRenderer.invoke('memory:getAppMemoryTotal'),
  readPerfNoticeSignals: (): Promise<PerfNoticeSignals> =>
    ipcRenderer.invoke('memory:readPerfNoticeSignals'),
  countHiddenBrowserPages: (hiddenForMs: number): Promise<number> =>
    ipcRenderer.invoke('memory:countHiddenBrowserPages', hiddenForMs),
  resourceWindowVisible: (): Promise<boolean> => ipcRenderer.invoke('memory:resourceWindowVisible'),
  onResourceWindowVisibility: (callback: (visible: boolean) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, visible: boolean): void =>
      callback(visible)
    ipcRenderer.on('memory:resourceWindowVisibility', listener)
    return () => ipcRenderer.removeListener('memory:resourceWindowVisibility', listener)
  }
} satisfies PreloadApi['memory']
