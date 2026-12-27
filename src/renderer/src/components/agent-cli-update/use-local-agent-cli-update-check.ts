import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { useEffect } from 'react'
import type { StoreApi } from 'zustand'
import type { AppState } from '@/store/types'
import { selectAgentCliMode } from '@/store/slices/runtime-host-updates/select-agent-cli-mode'
import { agentCliUpdateHostKey } from '@/store/slices/runtime-host-updates/agent-cli-update-check-scope'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useAppStore } from '@/store/index'
import { runtimeStatusSubscriptionsFor } from '@/store/slices/runtime-status/views/runtime-status-subscriptions'
import { runtimeHostConnectionStateForEntry } from '@/runtime/hosts/connections/runtime-host-connection-state'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'

const LOCAL_TARGET = { kind: 'local' } as const
// Defer background CLI update probes past initial launch so they do not spike startup memory/CPU.
const STARTUP_CHECK_DELAY_MS = 15_000
// Matches the host's hourly release cache so long-running windows discover new CLIs without restart.
const PERIODIC_CHECK_INTERVAL_MS = 60 * 60_000

export function installRemoteAgentCliUpdateChecks(store: StoreApi<AppState>): () => void {
  const statuses = runtimeStatusSubscriptionsFor(store)
  const sync = (ids: Iterable<string>) => {
    for (const id of ids) {
      const key = agentCliUpdateHostKey({ kind: 'environment', environmentId: id })
      const entry = statuses.readStatuses().get(id)
      if (!entry) {
        store.getState().setAgentCliHostStatus(key, { state: 'unknown' })
        continue
      }
      const state = runtimeHostConnectionStateForEntry(entry)
      const online = state === 'connected' || state === 'workspace-window-closed'
      if (online) {
        void store.getState().checkAgentCliUpdates({ kind: 'environment', environmentId: id })
      } else {
        store.getState().setAgentCliHostStatus(key, {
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

/** Checks this computer's CLIs shortly after launch and hourly while visible, and connected paired hosts as they connect, apart from the status bar so a hidden bar can't skip it. */
export function useLocalAgentCliUpdateCheck(): void {
  const settingsLoaded = useAppStoreKey('settings', (settings) => settings !== null)
  const mode = useAppStoreFields(['settings', 'orcaProfileAuthStatus'], selectAgentCliMode)
  const enabled = mode !== 'off'
  const auto = mode === 'auto' && !isPairedWebClientWindow()
  useEffect(() => {
    if (auto && window.api?.agentCliAutoUpdate) {
      return appStoreActions.followAgentCliAutoUpdate()
    }
    return undefined
  }, [auto])
  const checkAgentCliUpdates = appStoreActions.checkAgentCliUpdates
  const clearAgentCliUpdates = appStoreActions.clearAgentCliUpdates
  useEffect(() => {
    if (!settingsLoaded) {
      return
    }
    if (!enabled) {
      clearAgentCliUpdates()
      return
    }
    const stopRemote = installRemoteAgentCliUpdateChecks(useAppStore)
    let stopInterval: (() => void) | null = null
    const timer = window.setTimeout(() => {
      stopInterval = installWindowVisibilityInterval({
        run: () => {
          void checkAgentCliUpdates(LOCAL_TARGET)
        },
        intervalMs: PERIODIC_CHECK_INTERVAL_MS
      })
    }, STARTUP_CHECK_DELAY_MS)
    return () => {
      window.clearTimeout(timer)
      stopRemote()
      stopInterval?.()
    }
  }, [checkAgentCliUpdates, clearAgentCliUpdates, enabled, settingsLoaded])
}
