import { useEffect, useState } from 'react'
import {
  NINE_ROUTER_UNREACHABLE,
  type NineRouterUsage
} from '#shared/nine-router/nine-router-contract'
import { resolveNineRouterRefreshMs } from '#shared/nine-router/nine-router-settings'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useAppStoreKey } from '@/store/use-app-store-keys'

export type NineRouterReading = { usage: NineRouterUsage; readAt: number }

/** 9router's limits for the status bar: read now and on the Settings interval, paused while hidden. */
export function useNineRouterUsage(enabled: boolean): NineRouterReading | null {
  const pollMs = resolveNineRouterRefreshMs(
    useAppStoreKey('settings', (settings) => settings?.nineRouterUsageRefreshSeconds)
  )
  const [reading, setReading] = useState<NineRouterReading | null>(null)
  useEffect(() => {
    if (!enabled) {
      setReading(null)
      return
    }
    let live = true
    const keep = (usage: NineRouterUsage): void => {
      if (live) {
        setReading({ usage, readAt: Date.now() })
      }
    }
    // Why one at a time: a slow router's old answer must not land over a newer one.
    let reading = false
    const read = (): void => {
      if (reading) {
        return
      }
      reading = true
      void window.api.rateLimits
        .nineRouterUsage()
        .then(keep)
        .catch(() => keep(NINE_ROUTER_UNREACHABLE))
        .finally(() => {
          reading = false
        })
    }
    const stop = installWindowVisibilityInterval({ run: read, intervalMs: pollMs })
    return () => {
      live = false
      stop()
    }
  }, [enabled, pollMs])
  return reading
}
