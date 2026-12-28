import { runtimeEnvironmentIdUnlessTwin } from '@/lib/workspace/ownership/resolve-owner'
import { getResolvedExecutionHostIdForWorktree } from '@/lib/workspace/ownership/resolved-worktree-execution-host'
import {
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '#shared/execution-host/execution-host'
import type { AppState } from '../../../types'

/** The host the ownership snapshot names the workspace under; a direct SSH one has no environment. */
export function windowHostId(state: AppState, worktreeId: string): ExecutionHostId | null {
  const environmentId = runtimeEnvironmentIdUnlessTwin(state, worktreeId)
  return (
    getResolvedExecutionHostIdForWorktree(state, worktreeId) ??
    (environmentId ? toRuntimeExecutionHostId(environmentId) : null)
  )
}
