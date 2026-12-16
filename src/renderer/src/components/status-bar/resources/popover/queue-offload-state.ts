import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { resolveSchedulerSettings } from '../../../../../../shared/job-scheduler/job-scheduler-settings'

const RPC_TIMEOUT_MS = 8_000

// `supported` is absent on hosts that predate the field.
type QueueOffloadReply = { enabled?: boolean; macReachable?: boolean; supported?: boolean }

export type QueueOffloadEntry = QueueOffloadReply & { answered: boolean }

export function queueTargetFor(hostId: string): RuntimeClientTarget {
  return hostId === 'local' ? { kind: 'local' } : { kind: 'environment', environmentId: hostId }
}

/** One entry per host, shared by the Resource Manager card and Settings. */
export const useQueueOffloadStore = create<{ byHost: Partial<Record<string, QueueOffloadEntry>> }>(
  () => ({
    byHost: {}
  })
)

const writes = new Map<string, number>()

function patch(hostId: string, entry: Partial<QueueOffloadEntry>): void {
  useQueueOffloadStore.setState(({ byHost }) => ({
    byHost: { ...byHost, [hostId]: { ...(byHost[hostId] ?? { answered: false }), ...entry } }
  }))
}

export async function loadQueueOffload(hostId: string): Promise<void> {
  const writesBefore = writes.get(hostId)
  try {
    const reply = await callRuntimeRpc<QueueOffloadReply>(
      queueTargetFor(hostId),
      'queue.getOffload',
      {},
      { timeoutMs: RPC_TIMEOUT_MS, background: true }
    )
    // A toggle made while this read was in flight is newer than its answer.
    if (writes.get(hostId) === writesBefore) {
      patch(hostId, { ...reply, answered: true })
    }
  } catch {
    // Older hosts have no queue.getOffload; keep whatever is already known.
    patch(hostId, {})
  }
}

export async function saveQueueOffload(hostId: string, enabled: boolean): Promise<void> {
  writes.set(hostId, (writes.get(hostId) ?? 0) + 1)
  patch(hostId, { enabled })
  try {
    await callRuntimeRpc(
      queueTargetFor(hostId),
      'queue.setOffload',
      { enabled },
      { timeoutMs: RPC_TIMEOUT_MS }
    )
  } catch {
    await loadQueueOffload(hostId)
  }
}

export function useQueueOffload(
  hostId: string,
  preview = false
): {
  visible: boolean
  answered: boolean
  checked: boolean
  macReachable: boolean | null
  disabled: boolean
  saving: boolean
  toggle: (next: boolean) => void
} {
  const settings = useAppStoreKey('settings')
  const updateSettings = appStoreActions.updateSettings
  const resolved = resolveSchedulerSettings(settings?.jobScheduler)
  const entry = useQueueOffloadStore((state) => state.byHost[hostId])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!preview) {
      void loadQueueOffload(hostId)
    }
  }, [hostId, preview])

  // Another host shows and writes that host's switch, not this client's settings.
  const ownSettings = hostId === 'local' ? settings : null

  const toggle = (next: boolean): void => {
    setSaving(true)
    const tasks: Promise<unknown>[] = []
    if (ownSettings) {
      tasks.push(updateSettings({ jobScheduler: { ...resolved, offloadEnabled: next } }))
    }
    if (!preview) {
      tasks.push(saveQueueOffload(hostId, next))
    }
    void Promise.allSettled(tasks).finally(() => setSaving(false))
  }

  return {
    visible: entry !== undefined && entry.supported !== false,
    answered: entry?.answered ?? false,
    checked: ownSettings ? resolved.offloadEnabled : (entry?.enabled ?? false),
    macReachable: entry?.macReachable ?? null,
    disabled: !resolved.enabled,
    saving,
    toggle
  }
}
