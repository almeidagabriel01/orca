import { toast } from 'sonner'
import type { TerminalPaneSplitSource } from '#shared/feature-education/feature-education-telemetry'
import { errorMessage } from '#shared/errors/error-message'
import {
  parseRemoteRuntimePtyId,
  toRemoteRuntimePtyId
} from '#shared/remote-runtime/remote-runtime-pty-id'
import type { RuntimeTerminalSplit } from '#shared/terminal/runtime/runtime-terminal-contracts'
import { translate } from '@/i18n/i18n'
import { shouldEqualizeTerminalSplits } from '@/lib/terminal/layout/terminal-split-preference'
import type { PaneManager } from '@/lib/pane-manager/pane-manager'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { sendLayoutCommandToOwner } from '@/runtime/workspace-layout/commands/layout-owner-command'
import type { PtyTransport } from '../../pty-transport/pty-transport-types'
import { recordCreatedTerminalPaneSplit } from './terminal-pane-split-completion'

/**
 * Splits a floating terminal that runs on a paired server. The server splits its own pane and starts
 * the terminal, but floating tabs are never mirrored, so this window draws the pane and local main
 * records it.
 */
export async function splitFloatingServerPane(args: {
  worktreeId: string
  tabId: string
  manager: PaneManager
  getManager?: () => PaneManager | null
  paneTransports: Map<number, PtyTransport>
  pane: ManagedPane
  direction: 'vertical' | 'horizontal'
  source: TerminalPaneSplitSource
}): Promise<void> {
  const { worktreeId, tabId, pane, direction, source } = args
  const ptyId = args.paneTransports.get(pane.id)?.getPtyId()
  const remote = ptyId ? parseRemoteRuntimePtyId(ptyId) : null
  const environmentId = remote?.environmentId
  if (!remote || !environmentId) {
    toast.error(
      translate(
        'auto.runtime.webRuntimeSession.splitSourceUnpublished',
        'The pane didn’t split: its terminal hasn’t started on the host yet.'
      ),
      { id: 'web-runtime-host-tab-split-refused' }
    )
    return
  }
  const target = { kind: 'environment', environmentId } as const
  try {
    const { split } = await callRuntimeRpc<{ split: RuntimeTerminalSplit }>(
      target,
      'terminal.split',
      { terminal: remote.handle, direction }
    )
    const manager = args.getManager ? args.getManager() : args.manager
    const equalize = shouldEqualizeTerminalSplits()
    // The pane can be renumbered while the server answers.
    const paneId = manager?.getNumericIdForLeaf(pane.leafId) ?? null
    const created =
      paneId === null
        ? null
        : manager?.splitPane(paneId, direction, {
            leafId: split.leafId,
            ptyId: toRemoteRuntimePtyId(split.handle, environmentId),
            equalize
          })
    if (!manager || !created) {
      // The source closed meanwhile; nothing here would ever show or stop the new terminal.
      await callRuntimeRpc(target, 'terminal.close', { terminal: split.handle })
      return
    }
    recordCreatedTerminalPaneSplit(created, { source, direction, equalize })
    // An unrecorded pane would vanish on reload and leave its terminal running.
    const notRecorded = (): void => manager.closePane(created.id)
    sendLayoutCommandToOwner(
      worktreeId,
      {
        type: 'splitPane',
        tabId,
        leafId: pane.leafId,
        direction,
        equalize,
        newLeafId: created.leafId
      },
      { apply: () => {}, asToday: notRecorded, refused: notRecorded }
    )
  } catch (error) {
    toast.error(errorMessage(error))
  }
}
