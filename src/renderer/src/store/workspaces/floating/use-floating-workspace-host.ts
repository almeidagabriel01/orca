import { useMemo, useSyncExternalStore } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { translateHostDisplayLabel } from '@/runtime/hosts/display/execution-host-label'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { useRuntimeStatusByEnvironmentId } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { parseExecutionHostId, type ExecutionHostId } from '#shared/execution-host/execution-host'
import { FLOATING_TERMINAL_WORKTREE_ID } from '#shared/workspace/identity/floating-workspace-id'
import type { ExecutionHostRegistryEntry } from '#shared/execution-host/execution-host-registry-entry'
import {
  floatingWorkspaceHosts,
  readChosenFloatingWorkspaceHost,
  resolveFloatingWorkspaceHost,
  subscribeChosenFloatingWorkspaceHost
} from './floating-workspace-host'

/** Where a new floating tab opens. */
export function useFloatingWorkspaceHost(): ExecutionHostId {
  const picked = useSyncExternalStore(
    subscribeChosenFloatingWorkspaceHost,
    readChosenFloatingWorkspaceHost
  )
  return useAppStoreFields(
    ['runtimeEnvironments', 'runtimeEnvironmentCatalogHydrated', 'settings'],
    (state) => resolveFloatingWorkspaceHost(state, picked)
  )
}

/** The paired server this workspace's new tabs open on; null for this computer or a catalogued workspace. */
export function useFloatingNewTabEnvironmentId(worktreeId: string | null): string | null {
  const host = parseExecutionHostId(useFloatingWorkspaceHost())
  return worktreeId === FLOATING_TERMINAL_WORKTREE_ID && host?.kind === 'runtime'
    ? host.environmentId
    : null
}

/** The hosts to choose from; empty while no server is paired, when there is nothing to choose. */
export function useFloatingWorkspaceHostChoices(): ExecutionHostRegistryEntry[] {
  const t = useTranslate()
  const runtimeEnvironments = useAppStoreKey('runtimeEnvironments')
  const settings = useAppStoreKey('settings')
  const statuses = useRuntimeStatusByEnvironmentId()
  return useMemo(() => {
    const hosts = floatingWorkspaceHosts({ runtimeEnvironments, settings }, statuses)
    return hosts.length > 1
      ? hosts.map((host) => ({ ...host, label: translateHostDisplayLabel(host, t) }))
      : []
  }, [runtimeEnvironments, settings, statuses, t])
}
