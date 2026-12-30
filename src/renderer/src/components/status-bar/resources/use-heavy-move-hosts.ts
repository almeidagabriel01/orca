import { useEffect, useState } from 'react'
import { translate } from '@/i18n/i18n'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { getRepoExecutionHostId } from '#shared/execution-host/execution-host'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '../../../store/workspaces/catalog/workspace-record-fields'
import { getIndexedAllWorktrees } from '../../../store/slices/worktrees/listing/worktree-catalog-index'
import { getFolderWorkspaceWorktreeHostId } from '#shared/folder-workspaces/folder-workspace-worktree'
import { collectRuntimeResourceEnvironmentIds } from '../host-connections/runtime-host-resources'
import type { HeavyMoveHost } from './popover/resource-heavy-job-move'
import { readHeavyQueues } from './heavy-queue-auto-route-poll'

export const HEAVY_QUEUE_POLL_MS = 5_000

export function readHeavyQueue(hostId: string): Promise<unknown> {
  return hostId === 'local'
    ? window.api.memory.heavyQueue()
    : callRuntimeRpc<unknown>(
        { kind: 'environment', environmentId: hostId },
        'diagnostics.heavyQueue',
        undefined,
        { timeoutMs: HEAVY_QUEUE_POLL_MS, background: true, reuseRecentCompatibilityFailure: true }
      )
}

/** This client's host and each connected paired server that holds one of its workspaces. */
export function candidateHostIds(state: AppState): string[] {
  const environmentIds = collectRuntimeResourceEnvironmentIds([
    ...state.repos.map(getRepoExecutionHostId),
    ...getIndexedAllWorktrees(selectWorktreesByRepo(state)).map((worktree) => worktree.hostId),
    ...selectFolderWorkspaces(state).map(getFolderWorkspaceWorktreeHostId)
  ]).filter((id) => state.runtimeStatusByEnvironmentId.get(id)?.status)
  // Why: the web client has no host of its own to read.
  return isPairedWebClientWindow() ? environmentIds : ['local', ...environmentIds]
}

export function heavyHostLabel(id: string): string {
  return id === 'local'
    ? translate('resourceManager.hosts.local', 'This computer')
    : useAppStore.getState().runtimeEnvironments.find((environment) => environment.id === id)
        ?.name || id
}

const NO_HOSTS: readonly HeavyMoveHost[] = []

/** Every machine's heavy queue while the shown card is open. One machine has nowhere to move jobs to. */
export function useHeavyMoveHosts(minimumHosts = 2): readonly HeavyMoveHost[] {
  const [hosts, setHosts] = useState<readonly HeavyMoveHost[]>(NO_HOSTS)
  useEffect(() => {
    let cancelled = false
    let inFlight = false
    const unsupported = new Set<string>()
    const tick = (): void => {
      const ids = candidateHostIds(useAppStore.getState())
      if (ids.length < minimumHosts) {
        setHosts(NO_HOSTS)
        return
      }
      if (inFlight) {
        return
      }
      inFlight = true
      void readHeavyQueues(ids, readHeavyQueue, unsupported)
        .then((polled) => {
          if (!cancelled) {
            setHosts(polled.map(({ id, queue }) => ({ id, label: heavyHostLabel(id), queue })))
          }
        })
        .finally(() => {
          inFlight = false
        })
    }
    const stopInterval = installWindowVisibilityInterval({
      run: tick,
      intervalMs: HEAVY_QUEUE_POLL_MS
    })
    return () => {
      cancelled = true
      stopInterval()
    }
  }, [minimumHosts])
  return hosts
}
