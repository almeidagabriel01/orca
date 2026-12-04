import { useEffect } from 'react'
import type { StoreApi } from 'zustand'
import type { AppState } from '@/store/types'
import { useAppStore } from '@/store/index'
import { runtimeStatusSubscriptionsFor } from '@/store/slices/runtime-status/views/runtime-status-subscriptions'
import { runtimeHostConnectionStateForEntry } from '@/runtime/hosts/connections/runtime-host-connection-state'

const LOCAL_TARGET = { kind: 'local' } as const
// Defer background CLI update probes past initial launch so they do not spike startup memory/CPU.
const STARTUP_CHECK_DELAY_MS = 15_000

export function installRemoteAgentCliUpdateChecks(store: StoreApi<AppState>): () => void {
  const statuses = runtimeStatusSubscriptionsFor(store)
  const sync = (ids: Iterable<string>) => {
    for (const id of ids) {
      const entry = statuses.readStatuses().get(id)
      if (!entry) {
        store.getState().setAgentCliHostStatus(id, { state: 'unknown' })
        continue
      }
      const state = runtimeHostConnectionStateForEntry(entry)
      const online = state === 'connected' || state === 'workspace-window-closed'
      if (online) {
        void store.getState().checkAgentCliUpdates({ kind: 'environment', environmentId: id })
      } else {
        store.getState().setAgentCliHostStatus(id, {
          state: state === 'disconnected' || state === 'reconnecting' ? 'offline' : 'unknown'
        })
      }
    }
  }
  sync(
    new Set([
      ...statuses.readStatuses().keys(),
      ...store.getState().runtimeEnvironments.map((host) => host.id)
    ])
  )
  const stopStatuses = statuses.subscribeStatusChanges((change) => sync(change.ids))
  const stopCatalog = store.subscribe((state, previous) => {
    if (state.runtimeEnvironments !== previous.runtimeEnvironments) {
      sync(state.runtimeEnvironments.map((host) => host.id))
    }
  })
  return () => {
    stopStatuses()
    stopCatalog()
  }
}

/** Checks connected hosts independently of chat and status bar visibility. */
export function useLocalAgentCliUpdateCheck(): void {
  const settingsLoaded = useAppStore((s) => s.settings !== null)
  const enabled = useAppStore((s) => s.settings?.checkAgentCliUpdates !== false)
  const checkAgentCliUpdates = useAppStore((s) => s.checkAgentCliUpdates)
  const clearAgentCliUpdates = useAppStore((s) => s.clearAgentCliUpdates)
  useEffect(() => {
    if (!settingsLoaded) {
      return
    }
    if (!enabled) {
      clearAgentCliUpdates()
      return
    }
    const stop = installRemoteAgentCliUpdateChecks(useAppStore)
    const timer = window.setTimeout(() => {
      void checkAgentCliUpdates(LOCAL_TARGET)
    }, STARTUP_CHECK_DELAY_MS)
    return () => {
      window.clearTimeout(timer)
      stop()
    }
  }, [checkAgentCliUpdates, clearAgentCliUpdates, enabled, settingsLoaded])
}
