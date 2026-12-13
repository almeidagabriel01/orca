import { useState } from 'react'
import type { WorkerDockRowView } from './WorkerDockRow'

type Settlement = { dispatchId: string }
type Recorded = { action: 'clear' | 'clear-all' | 'restore'; id: string }

/** The harness's host side of Clear and its undo: it keeps cleared rows so an undo puts them back. */
export function useHarnessDismissals(
  setRows: (update: (current: WorkerDockRowView[]) => WorkerDockRowView[]) => void,
  record: (event: Recorded) => void
): (settlements: readonly Settlement[], acknowledged: boolean) => void {
  const [cleared] = useState(() => new Map<string, WorkerDockRowView>())
  return (settlements, acknowledged) => {
    const ids = new Set(settlements.map((item) => item.dispatchId))
    record({
      action: acknowledged ? (ids.size > 1 ? 'clear-all' : 'clear') : 'restore',
      id: settlements.map((item) => item.dispatchId).join(',')
    })
    if (!acknowledged) {
      setRows((current) => [...[...ids].flatMap((id) => cleared.get(id) ?? []), ...current])
      return
    }
    setRows((current) => {
      current
        .filter((row) => ids.has(row.dispatchId))
        .forEach((row) => cleared.set(row.dispatchId, row))
      return current.filter((row) => !ids.has(row.dispatchId))
    })
  }
}
