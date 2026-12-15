import { useEffect } from 'react'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { getProjectHostSetupProjectionFromState } from '@/store/projects/project-host-setup-selector'
import { getRepoRunHostProjectId } from '@/lib/workspace/creation/project-run-host'
import { extractIpcErrorMessage } from '@/runtime/errors/ipc-error'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import {
  getEffectiveRunHostId,
  hasRunHostPreference,
  isHeavyAutoOverflowOn
} from '../../../../../shared/execution-host/project-run-host-preference'
import { folderWorkspaceToWorktree } from '../../../../../shared/folder-workspaces/folder-workspace-worktree'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '../../../store/workspaces/catalog/workspace-record-fields'
import { getIndexedAllWorktrees } from '../../../store/slices/worktrees/listing/worktree-catalog-index'
import {
  checkHeavyJobMove,
  executeHeavyJobMove,
  type HeavyMoveHost
} from './popover/resource-heavy-job-move'
import {
  pickHeavyJobRoutes,
  runHeavyJobRoute,
  type HeavyJobRoute,
  setHeavyJobRouteNote,
  triedHeavyJobRoutes
} from './popover/resource-heavy-job-route'
import { OVERFLOW_RETRY_MS, pickOverflowRoutes } from './popover/heavy-job-overflow-route'

// Why app-lifetime: a failed overflow move retries after OVERFLOW_RETRY_MS, not every poll.
const overflowRetryAt = new Map<string, number>()
// Why: a move takes up to a minute and the job stays waiting meanwhile; without this each poll sends another.
const overflowBusyHostIds = new Set<string>()

function executionHostIdOf(cardId: string): ExecutionHostId {
  return cardId === 'local' ? LOCAL_EXECUTION_HOST_ID : toRuntimeExecutionHostId(cardId)
}

/**
 * Moves waiting heavy jobs to the project's (or the global) "Run on" host, once per job; then
 * sends jobs stuck on a full host to an idle one (overflow). Repos and worktrees are read when the queues arrive, so no store churn reruns it.
 */
export function useHeavyJobAutoRouter(hosts: readonly HeavyMoveHost[]): void {
  const settings = useAppStoreKey('settings')

  useEffect(() => {
    if (hosts.length < 2) {
      return
    }
    const io = {
      check: checkHeavyJobMove,
      execute: executeHeavyJobMove,
      note: setHeavyJobRouteNote,
      errorText: (error: unknown) => extractIpcErrorMessage(error, '')
    }
    const routes = hasRunHostPreference(settings) ? preferenceRoutes(hosts, settings) : []
    for (const route of routes) {
      void runHeavyJobRoute(route, triedHeavyJobRoutes, io)
    }
    if (!isHeavyAutoOverflowOn(settings)) {
      return
    }
    const now = Date.now()
    for (const route of pickOverflowRoutes(hosts, now, overflowRetryAt, overflowBusyHostIds)) {
      // Why skip tried: the preference owns a job it has tried (marked synchronously, so this tick too).
      if (triedHeavyJobRoutes.has(route.key)) {
        continue
      }
      overflowRetryAt.set(route.key, now + OVERFLOW_RETRY_MS)
      // Why a fresh set: overflow retries by time, not once ever.
      const busy = [route.source.id, route.target.id]
      busy.forEach((id) => overflowBusyHostIds.add(id))
      void runHeavyJobRoute(route, new Set(), io).finally(() =>
        busy.forEach((id) => overflowBusyHostIds.delete(id))
      )
    }
  }, [hosts, settings])
}

function preferenceRoutes(
  hosts: readonly HeavyMoveHost[],
  settings: Parameters<typeof getEffectiveRunHostId>[0]
): HeavyJobRoute[] {
  const state = useAppStore.getState()
  const projectHostSetups = getProjectHostSetupProjectionFromState(state).setups
  const repos = state.repos
  const worktrees = [
    ...getIndexedAllWorktrees(selectWorktreesByRepo(state)),
    ...selectFolderWorkspaces(state).map(folderWorkspaceToWorktree)
  ]
  const executionHostIds = hosts.map((host) => executionHostIdOf(host.id))
  return pickHeavyJobRoutes(hosts, triedHeavyJobRoutes, (host, job) => {
    const worktreeId = job.workspace?.worktreeId
    const hostId = executionHostIdOf(host.id)
    // Why the host check: the same worktree id can exist on two hosts.
    const worktree = worktreeId
      ? worktrees.find((row) => row.id === worktreeId && (!row.hostId || row.hostId === hostId))
      : undefined
    const repo = worktree ? repos.find((row) => row.id === worktree.repoId) : undefined
    if (!worktree || !repo) {
      return null
    }
    const projectId = getRepoRunHostProjectId(repo, projectHostSetups)
    const preferred = getEffectiveRunHostId(settings, projectId, executionHostIds)
    const index = preferred ? executionHostIds.indexOf(preferred.hostId) : -1
    return index === -1 ? null : hosts[index].id
  })
}
