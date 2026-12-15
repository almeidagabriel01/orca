import { useMemo } from 'react'
import type { MemorySnapshot } from '../../../../../shared/diagnostics/process-stats-types'
import type { PtyListedSession } from '../../../../../shared/terminal/pty/lifecycle/pty-listed-session'
import { useTranslate } from '@/i18n/use-translate'
import { buildResourceHostSummary, type ResourceHostSummary } from './popover/resource-host-summary'
import { readAgentPaneKeys } from './popover/resource-owner-split'

const NO_HOSTS: ResourceHostSummary[] = []

/** The shown machine's card, open-only like the owner split; empty label falls back to its id. */
export function useShownHostSummaries(
  open: boolean,
  snapshot: MemorySnapshot | null,
  sessions: readonly PtyListedSession[],
  serverHostId: `runtime:${string}` | null,
  shownLabel: string
): ResourceHostSummary[] {
  const t = useTranslate()
  return useMemo(() => {
    if (!open || !snapshot) {
      return NO_HOSTS
    }
    const environmentId = serverHostId?.slice('runtime:'.length)
    return [
      buildResourceHostSummary({
        id: environmentId ?? 'local',
        label: shownLabel || environmentId || t('resourceManager.hosts.local', 'This computer'),
        isLocal: !environmentId,
        snapshot,
        daemonSessions: sessions,
        panes: readAgentPaneKeys(serverHostId !== null)
      })
    ]
  }, [open, snapshot, sessions, serverHostId, shownLabel, t])
}
