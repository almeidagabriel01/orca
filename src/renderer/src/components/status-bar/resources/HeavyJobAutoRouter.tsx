import { useEffect, useState } from 'react'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useAppStore } from '@/store'
import type { HeavyMoveHost } from './popover/resource-heavy-job-move'
import { pollHeavyQueues } from './heavy-queue-auto-route-poll'
import { useHeavyJobAutoRouter } from './use-heavy-job-auto-router'
import { useResourceViewVisible } from './use-resource-view-visible'
import {
  HEAVY_QUEUE_POLL_MS as POLL_MS,
  candidateHostIds,
  heavyHostLabel as hostLabel,
  readHeavyQueue
} from './use-heavy-move-hosts'

/**
 * Reads every host's heavy queue so "Run on" and overflow route jobs with the Resource Manager closed.
 * Mounted while a preference is saved or overflow is on; paused while the window is hidden, since moves of
 * this computer's jobs need a visible window.
 */
export function HeavyJobAutoRouter(): null {
  const visible = useResourceViewVisible()
  const [hosts, setHosts] = useState<HeavyMoveHost[]>([])

  useEffect(() => {
    if (!visible) {
      return
    }
    let cancelled = false
    let inFlight = false
    const unsupported = new Set<string>()
    const tick = (): void => {
      if (inFlight) {
        return
      }
      inFlight = true
      const state = useAppStore.getState()
      void pollHeavyQueues(state.settings, candidateHostIds(state), readHeavyQueue, unsupported)
        .then((polled) => {
          if (cancelled) {
            return
          }
          const next = polled.map(({ id, queue }) => ({ id, label: hostLabel(id), queue }))
          setHosts((prev) => (prev.length === 0 && next.length === 0 ? prev : next))
        })
        .finally(() => {
          inFlight = false
        })
    }
    // Runs immediately when visible, then every POLL_MS; pauses while the window is hidden.
    const stopInterval = installWindowVisibilityInterval({ run: tick, intervalMs: POLL_MS })
    return () => {
      cancelled = true
      stopInterval()
      setHosts([])
    }
  }, [visible])

  useHeavyJobAutoRouter(hosts)
  return null
}
