import React, { useMemo } from 'react'
import { useHeavyMoveHosts } from '../use-heavy-move-hosts'
import { HostLabelByHostnameContext } from '../popover/resource-heavy-queue-host-note'
import { HostHeavyQueue } from '../popover/resource-usage-heavy-queue'

/** Every machine's heavy command queue under the machine list, read without sweeping processes. */
export function MachineHeavyQueues(): React.JSX.Element | null {
  const hosts = useHeavyMoveHosts(1)
  const movableHosts = useMemo(() => hosts.filter((host) => host.queue.canMoveHost), [hosts])
  const labelByHostname = useMemo(
    () =>
      new Map(
        hosts.flatMap(({ queue, label }) =>
          queue.hostname ? [[queue.hostname, label] as const] : []
        )
      ),
    [hosts]
  )
  if (hosts.length === 0) {
    return null
  }
  return (
    <HostLabelByHostnameContext.Provider value={labelByHostname}>
      <div className="min-h-0 overflow-y-auto border-t border-border scrollbar-sleek">
        {hosts.map(({ id, label, queue }) => (
          <div key={id} className="border-b border-border last:border-b-0">
            <p className="truncate px-3 pt-2 pb-1 text-xs font-medium" title={label}>
              {label}
            </p>
            <HostHeavyQueue hostId={id} label={label} queue={queue} movableHosts={movableHosts} />
          </div>
        ))}
      </div>
    </HostLabelByHostnameContext.Provider>
  )
}
