import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { runtimeHostPlatform } from '@/runtime/hosted-terminals/identity/pty-owner-machine-platform'
import { getExecutionHostHealthLabel } from '@/runtime/hosts/display/runtime-host-copy'
import type { RuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-host-status-entry'
import type { TerminalCreationExecutionFacts } from '@/store/terminals/terminal-contracts'
import type { AppState } from '@/store/types'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '#shared/execution-host/execution-host'
import { buildExecutionHostRegistry } from '#shared/execution-host/execution-host-registry'
import type { ExecutionHostRegistryEntry } from '#shared/execution-host/execution-host-registry-entry'
import { getHostDisplayLabelOverrides } from '#shared/execution-host/host-setting-overrides'

const STORAGE_KEY = 'orca-floating-workspace-host-v1'

type HostCatalogState = Pick<
  AppState,
  'runtimeEnvironments' | 'runtimeEnvironmentCatalogHydrated' | 'settings'
>

let chosen: ExecutionHostId | null | undefined
const listeners = new Set<() => void>()

/** The last host picked for new floating tabs, on this computer only; null until one is picked. */
export function readChosenFloatingWorkspaceHost(): ExecutionHostId | null {
  if (chosen === undefined) {
    try {
      chosen = parseExecutionHostId(window.localStorage.getItem(STORAGE_KEY))?.id ?? null
    } catch {
      chosen = null
    }
  }
  return chosen
}

export function subscribeChosenFloatingWorkspaceHost(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function chooseFloatingWorkspaceHost(hostId: ExecutionHostId): void {
  chosen = hostId
  try {
    window.localStorage.setItem(STORAGE_KEY, hostId)
  } catch {
    // Storage can be unavailable or full; the pick still holds for this session.
  }
  listeners.forEach((listener) => listener())
}

/** This computer and the paired Orca servers; SSH hosts and managed VMs have no floating workspace to pick. */
export function floatingWorkspaceHosts(
  state: Pick<HostCatalogState, 'runtimeEnvironments' | 'settings'>,
  statuses: RuntimeStatuses
): ExecutionHostRegistryEntry[] {
  return buildExecutionHostRegistry({
    repos: [],
    settings: null,
    hostSource: 'configured-only',
    runtimeEnvironments: state.runtimeEnvironments,
    runtimeStatusByEnvironmentId: statuses,
    hostLabelOverrides: getHostDisplayLabelOverrides(state.settings)
  }).filter(
    (host) =>
      host.kind === 'local' ||
      (host.source !== 'ephemeral-vm' &&
        state.runtimeEnvironments.some((entry) => toRuntimeExecutionHostId(entry.id) === host.id))
  )
}

/** Where a new floating tab opens: the picked host, or this computer once that server is unpaired. */
export function resolveFloatingWorkspaceHost(
  state: HostCatalogState,
  picked = readChosenFloatingWorkspaceHost()
): ExecutionHostId {
  const host = parseExecutionHostId(picked)
  if (host?.kind !== 'runtime') {
    return LOCAL_EXECUTION_HOST_ID
  }
  const unpaired =
    state.runtimeEnvironmentCatalogHydrated &&
    !state.runtimeEnvironments.some((entry) => entry.id === host.environmentId)
  return unpaired ? LOCAL_EXECUTION_HOST_ID : host.id
}

/** The host a new floating tab may open on now; null, with a notice, while that server is unreachable. */
export function admitFloatingWorkspaceHost(
  state: HostCatalogState & Pick<AppState, 'runtimeStatusByEnvironmentId'>,
  hostId: ExecutionHostId = resolveFloatingWorkspaceHost(state)
): ExecutionHostId | null {
  if (parseExecutionHostId(hostId)?.kind !== 'runtime') {
    return LOCAL_EXECUTION_HOST_ID
  }
  const host = floatingWorkspaceHosts(state, state.runtimeStatusByEnvironmentId).find(
    ({ id }) => id === hostId
  )
  if (host?.health === 'available') {
    return hostId
  }
  toast.error(
    translate('floatingWorkspace.host.unreachable', 'Could not open a tab on {{host}}', {
      host: host?.label ?? hostId
    }),
    {
      description: translate(
        'floatingWorkspace.host.unreachableDetail',
        '{{status}}. Reconnect it, or pick another computer in the + menu.',
        {
          status: getExecutionHostHealthLabel(
            host?.health ?? 'disconnected',
            host?.blockedReason,
            translate,
            host?.vmState
          )
        }
      )
    }
  )
  return null
}

/**
 * Creation facts for a floating tab on a paired Orca server; null keeps the tab on this computer.
 * No directory rides along: the server starts the tab in its own floating directory, since this
 * client's directory and trusted folders name paths on this computer only.
 */
export function floatingWorkspaceHostExecutionFacts(
  statuses: RuntimeStatuses,
  hostId: string | null | undefined
): TerminalCreationExecutionFacts | null {
  const host = parseExecutionHostId(hostId)
  if (host?.kind !== 'runtime') {
    return null
  }
  return {
    hostId: host.id,
    connectionId: null,
    platform: runtimeHostPlatform(statuses, host.environmentId),
    isRemote: true,
    isWsl: false
  }
}
