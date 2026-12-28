import { ownWorkspaceValues } from '@/lib/workspace/ownership/own-workspace-entries'
import type { AppState } from '@/store/types'
import type { RuntimeTerminalSummaryWithoutPreview } from '#shared/terminal/runtime/runtime-terminal-contracts'
import { isTerminalLeafId } from '#shared/workspace-layout/stable-pane-id'
import { hasClosedTerminalTabRecord } from '#shared/workspace-layout/terminal-surfaces/closed-terminal-tab-tombstones'
import { isValidHostTerminalTabId } from '#shared/workspace-layout/terminal-surfaces/terminal-tab-id'

/**
 * A server finds a pane again only by its own tab and pane ids, so its terminal opens here only when a
 * tab can carry both (an orphaned terminal has neither) and this window neither holds nor closed that tab id.
 */
export function canOpenHostTerminal(
  state: Pick<AppState, 'tabsByWorktree' | 'closedTerminalTabTombstonesByTabId'>,
  { tabId, leafId }: Pick<RuntimeTerminalSummaryWithoutPreview, 'tabId' | 'leafId'>
): boolean {
  return (
    isValidHostTerminalTabId(tabId) &&
    isTerminalLeafId(leafId) &&
    !hasClosedTerminalTabRecord(state.closedTerminalTabTombstonesByTabId, tabId) &&
    !ownWorkspaceValues(state.tabsByWorktree).some((tabs) => tabs.some((tab) => tab.id === tabId))
  )
}
