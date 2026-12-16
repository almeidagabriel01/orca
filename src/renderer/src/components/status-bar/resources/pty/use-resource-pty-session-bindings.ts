import { useMemo, useState } from 'react'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import * as openSlices from '../resource-usage-open-slices'
import type { ResourceSessionBindingInputs } from '../workspace-attribution/resource-session-bindings'
import { createPtyTabBindingSelector, withPtyTabBindings } from './resource-pty-tab-bindings'

/** The PTYs tab's session bindings and Recent stamps, read only while that tab is shown. */
export function useResourcePtySessionBindings(
  ptyViewActive: boolean,
  {
    ptyIdsByTabId,
    terminalLayoutsByTabId,
    workspaceSessionReady
  }: Omit<ResourceSessionBindingInputs, 'tabsByWorktree' | 'deferredSshSessionIdsByTabId'>
) {
  // Why: the PTYs tab orders workspaces by Recent, which live stamps hold until the record catches up.
  const worktreeActivityStamps = useAppStoreFields(['worktreeActivityStamps'], (s) =>
    openSlices.getResourceUsageWorktreeActivityStamps(s, ptyViewActive)
  )
  const folderActivityStamps = useAppStoreFields(['folderActivityStamps'], (s) =>
    openSlices.getResourceUsageFolderActivityStamps(s, ptyViewActive)
  )
  const ptyActivityStamps = useMemo(
    () => ({ worktreeActivityStamps, folderActivityStamps }),
    [worktreeActivityStamps, folderActivityStamps]
  )
  const [selectPtyTabBindings] = useState(createPtyTabBindingSelector)
  const ptyTabsByWorktree = useAppStoreFields(['tabsByWorktree'], (s) =>
    selectPtyTabBindings(openSlices.getResourceUsageTabsByWorktree(s, ptyViewActive))
  )
  const ptySessionBindings = useMemo(
    () =>
      withPtyTabBindings(ptyTabsByWorktree, {
        ptyIdsByTabId,
        terminalLayoutsByTabId,
        workspaceSessionReady
      }),
    [ptyTabsByWorktree, ptyIdsByTabId, terminalLayoutsByTabId, workspaceSessionReady]
  )
  return { ptySessionBindings, ptyActivityStamps }
}
