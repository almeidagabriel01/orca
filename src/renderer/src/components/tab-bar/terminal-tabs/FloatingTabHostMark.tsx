import { Server } from 'lucide-react'
import {
  EXECUTION_HOST_LABEL_FIELDS,
  selectExecutionHostDisplayLabel
} from '@/runtime/hosts/display/execution-host-display-label'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import { FLOATING_TERMINAL_WORKTREE_ID } from '#shared/workspace/identity/floating-workspace-id'

/** Names the server a floating tab runs on; the panel mixes hosts, and a local tab needs no mark. */
export function FloatingTabHostMark({
  unifiedTabId
}: {
  unifiedTabId: string
}): React.JSX.Element | null {
  const hostId = useAppStoreKey(
    'unifiedTabsByWorktree',
    (tabs) =>
      tabs[FLOATING_TERMINAL_WORKTREE_ID]?.find((tab) => tab.id === unifiedTabId)?.executionHostId
  )
  const label = useAppStoreFields(EXECUTION_HOST_LABEL_FIELDS, (state) =>
    hostId && hostId !== LOCAL_EXECUTION_HOST_ID
      ? selectExecutionHostDisplayLabel(state, hostId)
      : null
  )
  return label === null ? null : (
    <span
      data-tab-host-mark=""
      title={label}
      className="mr-1 flex max-w-20 shrink-0 items-center gap-1 text-2xs text-muted-foreground"
    >
      <Server className="size-3 shrink-0" aria-hidden />
      <span className="truncate">{label}</span>
    </span>
  )
}
