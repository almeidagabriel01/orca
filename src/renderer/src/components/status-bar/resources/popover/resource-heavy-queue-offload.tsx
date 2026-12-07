import React, { useEffect, useState } from 'react'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { PinnedSignature } from '../../../../../../shared/job-scheduler/job-scheduler-types'
import { resolveSchedulerSettings } from '../../../../../../shared/job-scheduler/job-scheduler-settings'

const RPC_TIMEOUT_MS = 8_000

export type QueueOffloadState = {
  enabled: boolean
  macReachable: boolean
}

export type QueueOffloadOverride = {
  enabled?: boolean
  macReachable: boolean | null
}

function targetFor(hostId: string): RuntimeClientTarget {
  return hostId === 'local' ? { kind: 'local' } : { kind: 'environment', environmentId: hostId }
}

export function callQueueGetOffload(hostId: string): Promise<QueueOffloadState> {
  return callRuntimeRpc<QueueOffloadState>(
    targetFor(hostId),
    'queue.getOffload',
    {},
    { timeoutMs: RPC_TIMEOUT_MS, background: true }
  )
}

export function callQueueSetOffload(hostId: string, enabled: boolean): Promise<unknown> {
  return callRuntimeRpc(
    targetFor(hostId),
    'queue.setOffload',
    { enabled },
    { timeoutMs: RPC_TIMEOUT_MS }
  )
}

export function callQueueListPinned(hostId = 'local'): Promise<{ pinned: PinnedSignature[] }> {
  return callRuntimeRpc<{ pinned: PinnedSignature[] }>(
    targetFor(hostId),
    'queue.listPinned',
    {},
    { timeoutMs: RPC_TIMEOUT_MS, background: true }
  )
}

export function callQueueReleasePinned(signature: string, hostId = 'local'): Promise<unknown> {
  return callRuntimeRpc(
    targetFor(hostId),
    'queue.releasePinned',
    { signature },
    { timeoutMs: RPC_TIMEOUT_MS }
  )
}

/** Synchronized "Run on Mac" toggle + Mac reachability indicator inside the Resource Manager queue. */
export function QueueMacOffloadBar({
  hostId,
  override
}: {
  hostId: string
  override?: QueueOffloadOverride
}): React.JSX.Element {
  const t = useTranslate()
  const settings = useAppStore((state) => state.settings)
  const updateSettings = useAppStore((state) => state.updateSettings)
  const resolved = resolveSchedulerSettings(settings?.jobScheduler)
  const [rpcEnabled, setRpcEnabled] = useState<boolean | null>(null)
  const [macReachable, setMacReachable] = useState<boolean | null>(override?.macReachable ?? null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (override !== undefined) {
      setMacReachable(override.macReachable)
      return
    }
    let cancelled = false
    void callQueueGetOffload(hostId).then(
      (res) => {
        if (cancelled) {
          return
        }
        if (typeof res?.enabled === 'boolean') {
          setRpcEnabled(res.enabled)
        }
        if (typeof res?.macReachable === 'boolean') {
          setMacReachable(res.macReachable)
        }
      },
      () => {
        // RPC may not be available on older daemons; keep settings state cleanly.
      }
    )
    return () => {
      cancelled = true
    }
  }, [hostId, override])

  // Another host's card shows and writes that host's switch, not this client's settings.
  const ownSettings = hostId === 'local' ? settings : null
  const checked =
    override?.enabled ?? (ownSettings ? resolved.offloadEnabled : (rpcEnabled ?? false))

  const toggle = (next: boolean): void => {
    setSaving(true)
    setRpcEnabled(next)
    const tasks: Promise<unknown>[] = []
    if (ownSettings) {
      tasks.push(
        updateSettings({
          jobScheduler: { ...resolved, offloadEnabled: next }
        })
      )
    }
    if (override === undefined) {
      tasks.push(callQueueSetOffload(hostId, next).catch(() => undefined))
    }
    void Promise.allSettled(tasks).finally(() => setSaving(false))
  }

  return (
    <div
      data-queue-mac-offload
      className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 px-3 py-1.5 text-2xs"
    >
      <label className="flex cursor-pointer items-center gap-2 text-foreground">
        <Switch
          size="compact"
          checked={checked}
          disabled={saving || !resolved.enabled}
          pending={saving ? 'saving' : undefined}
          onCheckedChange={toggle}
        />
        <span className="font-medium">
          {t('resourceManager.heavyQueue.runOnMac', 'Run on Mac')}
        </span>
      </label>
      {macReachable !== null && (
        <span
          data-queue-mac-status={macReachable ? 'reachable' : 'unreachable'}
          className={cn(
            'inline-flex items-center gap-1.5 text-3xs',
            macReachable ? 'text-status-success' : 'text-muted-foreground'
          )}
        >
          <span
            aria-hidden
            className={cn(
              'size-1.5 rounded-full',
              macReachable ? 'bg-status-success' : 'bg-muted-foreground/50'
            )}
          />
          {macReachable
            ? t('resourceManager.heavyQueue.macReachable', 'Mac reachable')
            : t('resourceManager.heavyQueue.macUnreachable', 'Mac unreachable')}
        </span>
      )}
    </div>
  )
}
