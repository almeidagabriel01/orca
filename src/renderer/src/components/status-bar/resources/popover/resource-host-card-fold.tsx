import React from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { HostMachineTotals } from '../../host-connections/runtime-host-resources'
import { formatUsedOfTotal } from './resource-host-meters'
import { cpuCoresText } from './resource-host-cpu-cores'

export const HOST_CARD_COLLAPSED_STORAGE_KEY = 'orca.resourceManager.hostCardCollapsed'

export function HostCardChevron({
  collapsed,
  label,
  onToggle
}: {
  collapsed: boolean
  label: string
  onToggle: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      aria-label={
        collapsed
          ? t('resourceManager.hosts.expandCard', 'Expand {{value0}}', { value0: label })
          : t('resourceManager.hosts.collapseCard', 'Collapse {{value0}}', { value0: label })
      }
      className="-ml-1 shrink-0 rounded-sm p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {collapsed ? (
        <ChevronRight className="size-3" aria-hidden />
      ) : (
        <ChevronDown className="size-3" aria-hidden />
      )}
    </button>
  )
}

/** A folded card's or metrics block's one line: CPU and RAM stay readable without unfolding. */
export function HostCollapsedSummary({
  machine,
  terminals,
  className = 'px-3 pt-1 pb-2.5'
}: {
  machine: HostMachineTotals | null
  terminals?: number
  className?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  if (!machine) {
    return null
  }
  const heavyOutside = machine.outsideQueue?.length
  const parts = [
    machine.hostCores
      ? `${t('auto.components.status.bar.ResourceUsageStatusSegment.298f4be7f2', 'CPU')} ${cpuCoresText(machine.hostCores, t)}`
      : machine.cpuPercent === null
        ? null
        : `${t('auto.components.status.bar.ResourceUsageStatusSegment.298f4be7f2', 'CPU')} ${Math.round(machine.cpuPercent)}%`,
    machine.memory
      ? `${t('resourceManager.hosts.ram', 'RAM')} ${formatUsedOfTotal(machine.memory)}`
      : null,
    terminals === undefined
      ? null
      : t('resourceManager.hosts.terminals', '{{count}} terminals', {
          count: terminals,
          defaultValue_one: '{{count}} terminal'
        }),
    heavyOutside
      ? t('resourceManager.hosts.outsideCount', '{{count}} heavy outside the queue', {
          count: heavyOutside
        })
      : null
  ].filter(Boolean)
  return (
    <p className={`${className} text-2xs tabular-nums text-muted-foreground`}>
      {parts.join(' · ')}
    </p>
  )
}
