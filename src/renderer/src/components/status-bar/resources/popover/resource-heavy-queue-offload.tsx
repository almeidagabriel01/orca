import React from 'react'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { PinnedSignature } from '../../../../../../shared/job-scheduler/job-scheduler-types'
import { queueTargetFor as targetFor, useQueueOffload } from './queue-offload-state'

export type QueueOffloadOverride = {
  enabled?: boolean
  macReachable: boolean | null
}

const RPC_TIMEOUT_MS = 8_000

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
}): React.JSX.Element | null {
  const t = useTranslate()
  const offload = useQueueOffload(hostId, override !== undefined)
  if (override === undefined && !offload.visible) {
    return null
  }
  const checked = override?.enabled ?? offload.checked
  const macReachable = override === undefined ? offload.macReachable : override.macReachable

  return (
    <div
      data-queue-mac-offload
      className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 px-3 py-1.5 text-2xs"
    >
      <label className="flex cursor-pointer items-center gap-2 text-foreground">
        <Switch
          size="compact"
          checked={checked}
          disabled={offload.saving || offload.disabled}
          pending={offload.saving ? 'saving' : undefined}
          onCheckedChange={offload.toggle}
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
