import type { Translate } from '@/i18n/use-translate'
import type { AgentChildRowModel } from '../../../../../../../shared/agent-status/presentation/agent-child-row-model'
import type { WorkerDockRowView } from './WorkerDockRow'
import {
  dismissWorkerDockRows,
  restoreWorkerDockRows,
  toastWorkerDockDismissed,
  type WorkerDockLocalDismissal,
  workerDockLocallyDismissible
} from './worker-dock-dismissals'

// The key names the ending too, so work that runs and ends again shows until dismissed again.
export function withWorkerDismissKey<
  T extends {
    id: string
    state: WorkerDockRowView['state']
    settlement?: string | null
    changedAt: number | null
    ownerActionsAvailable?: boolean
  }
>(row: T): T & { dismissKey?: string } {
  return workerDockLocallyDismissible(row)
    ? { ...row, dismissKey: `${row.id}\0${row.settlement ?? row.changedAt ?? ''}` }
    : row
}

export function providerDismissKey(
  sessionId: string | undefined,
  row: AgentChildRowModel,
  state: WorkerDockRowView['state']
): string | undefined {
  return workerDockLocallyDismissible({ state, finished: row.settled })
    ? `${sessionId ?? ''}\0${row.kind}\0${row.id}\0${row.settledAt ?? ''}`
    : undefined
}

export function dismissWorkerDockRow(t: Translate, row: { dismissKey?: string }): void {
  const keys = row.dismissKey ? [row.dismissKey] : []
  if (keys.length) {
    dismissWorkerDockRows(keys)
    toastWorkerDockDismissed(t, 1, () => restoreWorkerDockRows(keys))
  }
}

/** Clear all: the host clears its own rows; rows only this window knows about are dismissed here. */
export function clearWorkerDockRows(
  t: Translate,
  rows: readonly { dismissKey?: string }[],
  onClearAll: ((local?: WorkerDockLocalDismissal) => void) | undefined
): void {
  const keys = rows.flatMap((row) => row.dismissKey ?? [])
  dismissWorkerDockRows(keys)
  const local = keys.length
    ? { count: keys.length, undo: () => restoreWorkerDockRows(keys) }
    : undefined
  if (onClearAll) {
    onClearAll(local)
  } else if (local) {
    toastWorkerDockDismissed(t, local.count, local.undo)
  }
}
