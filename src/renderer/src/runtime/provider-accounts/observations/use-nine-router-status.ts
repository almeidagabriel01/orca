import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type {
  NineRouterChange,
  NineRouterStatus,
  NineRouterStrategy
} from '#shared/nine-router/nine-router-contract'
import { resolveNineRouterRefreshMs } from '#shared/nine-router/nine-router-settings'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'

export type NineRouterStatusControl = {
  /** Undefined while the first read runs; null when that host has no 9router that reports. */
  status: NineRouterStatus | null | undefined
  setStrategy: (strategy: NineRouterStrategy) => void
  setAccountActive: (id: string, active: boolean) => void
}

type StatusRead = { host: string; status: NineRouterStatus | null; readAt: number }

/** Every reader of a host, so a change made in one place shows in all at once. */
const changeReaders = new Set<(read: StatusRead) => void>()

/** The status of the 9router on the host that runs the agents; a null target reads nothing. */
export function useNineRouterStatus(target: RuntimeClientTarget | null): NineRouterStatusControl {
  const t = useTranslate()
  const pollMs = resolveNineRouterRefreshMs(
    useAppStoreKey('settings', (settings) => settings?.nineRouterUsageRefreshSeconds)
  )
  const hostKey = target ? (target.kind === 'environment' ? target.environmentId : 'local') : null
  const [read, setRead] = useState<StatusRead>()
  const hostTarget = useCallback(
    (): RuntimeClientTarget =>
      hostKey === 'local' || hostKey === null
        ? { kind: 'local' }
        : { kind: 'environment', environmentId: hostKey },
    [hostKey]
  )
  // Why counted: a read sent before a change must not undo it when it answers later.
  const changes = useRef(0)
  useEffect(() => {
    if (!hostKey) {
      return
    }
    let live = true
    const changed = (next: StatusRead): void => {
      if (next.host === hostKey) {
        changes.current += 1
        setRead(next)
      }
    }
    changeReaders.add(changed)
    // Why one at a time: a slow router's old answer must not land over a newer one.
    let reading = false
    const keep = (status: NineRouterStatus | null): void => {
      if (live) {
        // Why kept for a while: one failed read must not flip the menu back to the model list.
        setRead((last) =>
          !status && last?.host === hostKey && Date.now() - last.readAt < 2 * pollMs
            ? last
            : { host: hostKey, status, readAt: Date.now() }
        )
      }
    }
    // An older host has no such method, which reads the same as no 9router.
    const stop = installWindowVisibilityInterval({
      run: () => {
        if (reading) {
          return
        }
        reading = true
        const sent = changes.current
        const keepUnlessChanged = (status: NineRouterStatus | null): void => {
          if (sent === changes.current) {
            keep(status)
          }
        }
        void callRuntimeRpc(hostTarget(), 'accounts.nineRouterStatus', undefined, {
          background: true
        })
          .then(keepUnlessChanged)
          .catch(() => keepUnlessChanged(null))
          .finally(() => {
            reading = false
          })
      },
      intervalMs: pollMs
    })
    return () => {
      live = false
      changeReaders.delete(changed)
      stop()
    }
  }, [hostKey, hostTarget, pollMs])

  const apply = (change: Promise<NineRouterChange>): void => {
    const host = hostKey
    changes.current += 1
    void change
      .catch((): NineRouterChange => ({ ok: false, error: 'unavailable' }))
      .then((result) => {
        if (result.ok) {
          if (host) {
            const next = { host, status: result.status, readAt: Date.now() }
            changeReaders.forEach((reader) => reader(next))
          }
          return
        }
        toast.error(
          result.error === 'last_active_account'
            ? t(
                'components.native-chat.nineRouter.lastActive',
                'This is the only account on for this provider.'
              )
            : t(
                'components.native-chat.nineRouter.changeFailed',
                "Couldn't change the 9router. Try again."
              )
        )
      })
  }
  return {
    // A host this window can't ask has nothing to report.
    status: !hostKey ? null : read?.host === hostKey ? read.status : undefined,
    setStrategy: (strategy) =>
      apply(callRuntimeRpc(hostTarget(), 'accounts.nineRouterSettings', { strategy })),
    setAccountActive: (id, active) =>
      apply(callRuntimeRpc(hostTarget(), 'accounts.nineRouterAccount', { id, active }))
  }
}
