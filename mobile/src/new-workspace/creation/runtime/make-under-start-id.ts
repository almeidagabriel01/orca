import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import { sessionWorktreeRecordRead } from '../../../worktree/catalog/session-worktree-record-operations'
import { classifyWorktreeShowResponse } from '../../../worktree/navigation/worktree-show-resolution'
import {
  releaseLauncherStartId,
  stopAwaitingLauncherStart,
  type LauncherStartId
} from '../../launcher/launcher-start-id'
import type { WorktreeCreateResult } from '../worktree-create-retry'

async function isWorkspaceDeleted(client: RpcClient, worktreeId: string): Promise<boolean> {
  const response = await sessionWorktreeRecordRead
    .request(client, { worktree: `id:${worktreeId}` })
    .catch(() => null)
  return response !== null && classifyWorktreeShowResponse(response) === 'missing'
}

/** A lost answer throws and keeps the id, so the same task started again gets the workspace it made. */
export async function makeUnderStartId(
  client: RpcClient,
  draftKey: string,
  startId: LauncherStartId | null,
  make: (startId: LauncherStartId | null) => Promise<WorktreeCreateResult>
): Promise<{ result: WorktreeCreateResult; uncertain: boolean }> {
  let result: WorktreeCreateResult
  try {
    result = await make(startId)
    if (
      startId?.again &&
      'worktreeId' in result &&
      (await isWorkspaceDeleted(client, result.worktreeId))
    ) {
      result = await make(null)
    }
  } finally {
    if (startId) {
      stopAwaitingLauncherStart(startId.id)
    }
  }
  // Refused on a resend after a lost reply: the first send may have created it.
  const uncertain =
    'error' in result && (result.replayed === true || result.outcomeUnknown === true)
  // Still uncertain the second time, the computer can't tell: the next start is a new one.
  if (startId && (startId.again || !uncertain)) {
    await releaseLauncherStartId(draftKey, startId.id)
  }
  return { result, uncertain }
}
