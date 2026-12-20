import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useShallow } from '@/store/shallow'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { toRuntimeExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { useRuntimeHostResources } from '../../host-connections/use-runtime-host-resources'
import { useResourceSessionInventory } from '../inventory/use-resource-session-inventory'
import { RESOURCE_POLL_MS, useResourceMemorySnapshot } from '../use-resource-memory-snapshot'
import { readAgentPaneKeys } from './resource-owner-split'
import {
  buildResourceHostSummary,
  orderHostCards,
  unsampledHostSummary,
  type ResourceHostProblem,
  type ResourceHostSummary
} from './resource-host-summary'
import { ShownHostCard } from './resource-usage-hosts-summary'

type Report = (summary: ResourceHostSummary) => void

/** This computer while a server is chosen; the panel's own local reads are off then. */
function LocalSampler({ label, onSummary }: { label: string; onSummary: Report }): null {
  const t = useTranslate()
  useResourceMemorySnapshot(true)
  const snapshot = useAppStoreKey('memorySnapshot')
  const ready = useAppStoreKey('workspaceSessionReady')
  const sessions = useResourceSessionInventory(ready, true).sessionInventory.sessions
  const name = label || t('resourceManager.hosts.local', 'This computer')
  const summary = useMemo(
    () =>
      snapshot
        ? buildResourceHostSummary({
            id: 'local',
            label: name,
            isLocal: true,
            snapshot,
            daemonSessions: sessions,
            panes: readAgentPaneKeys(false)
          })
        : unsampledHostSummary('local', name, null),
    [snapshot, sessions, name]
  )
  useEffect(() => onSummary(summary), [summary, onSummary])
  return null
}

function ServerSampler({
  environmentId,
  label,
  onSummary
}: {
  environmentId: string
  label: string
  onSummary: Report
}): null {
  const { result } = useRuntimeHostResources(true, environmentId, RESOURCE_POLL_MS)
  const summary = useMemo(() => {
    if (result?.status === 'sampled') {
      return buildResourceHostSummary({
        id: environmentId,
        label,
        isLocal: false,
        snapshot: result.snapshot,
        daemonSessions: [],
        panes: readAgentPaneKeys(true)
      })
    }
    return unsampledHostSummary(environmentId, label, result?.status ?? null)
  }, [result, environmentId, label])
  useEffect(() => onSummary(summary), [summary, onSummary])
  return null
}

/** Every machine's card, this computer then servers as paired; the others are read only on screen. */
export function AllHostCards({
  chosen,
  active,
  serverEnvironmentId,
  serverLabel,
  serverProblem,
  localLabel
}: {
  /** The chosen machine's card from the panel's own reads; empty until it has a sample. */
  chosen: readonly ResourceHostSummary[]
  active: boolean
  serverEnvironmentId: string | null
  serverLabel: string | null
  serverProblem: ResourceHostProblem | null
  localLabel: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const environments = useAppStoreKey('runtimeEnvironments')
  const [sampled, setSampled] = useState<Record<string, ResourceHostSummary>>({})
  const report = useCallback<Report>(
    (summary) =>
      setSampled((prev) =>
        prev[summary.id] === summary ? prev : { ...prev, [summary.id]: summary }
      ),
    []
  )
  const servers = active
    ? environments.filter((environment) => environment.id !== serverEnvironmentId)
    : []
  const serverLabels = useAppStoreFields(
    [
      'settings',
      'runtimeEnvironments',
      'runtimeStatusByEnvironmentId',
      'sshTargetLabels',
      'removedSshTargetLabels',
      'sshStateByEnvironment'
    ],
    useShallow((s) =>
      servers.map((server) =>
        selectExecutionHostDisplayLabel(s, toRuntimeExecutionHostId(server.id))
      )
    )
  )
  // The web client has no host of its own to read.
  const hasLocal = !isPairedWebClientWindow()
  const readsLocal = active && serverEnvironmentId !== null && hasLocal
  const otherIds = [...(readsLocal ? ['local'] : []), ...servers.map((server) => server.id)]
  const chosenId = serverEnvironmentId ?? 'local'
  const order = [
    ...new Set([
      ...(hasLocal ? ['local'] : []),
      ...environments.map((environment) => environment.id),
      // A followed server missing from the list keeps its card.
      ...(serverEnvironmentId ? [serverEnvironmentId] : [])
    ])
  ]
  const chosenName = serverEnvironmentId
    ? serverLabel || serverEnvironmentId
    : localLabel || t('resourceManager.hosts.local', 'This computer')
  const hosts = orderHostCards(
    order,
    chosen,
    chosen.length === 0 ? unsampledHostSummary(chosenId, chosenName, serverProblem) : null,
    otherIds.flatMap((id) => sampled[id] ?? [])
  )
  return (
    <>
      {readsLocal && <LocalSampler label={localLabel} onSummary={report} />}
      {servers.map((server, index) => (
        <ServerSampler
          key={server.id}
          environmentId={server.id}
          label={serverLabels[index] ?? server.id}
          onSummary={report}
        />
      ))}
      {hosts.length > 0 && <ShownHostCard hosts={hosts} />}
    </>
  )
}
