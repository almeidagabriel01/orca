import React from 'react'
import { TriangleAlert } from 'lucide-react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { uiNumberFormat } from '@/i18n/ui-intl-formatters'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { HostCpuCores } from '../../host-connections/runtime-host-resources'
import { percentTone, type MeterTone } from './resource-host-meters'

const USED_BAR_CLS: Record<MeterTone, string> = {
  normal: 'bg-foreground/50',
  warning: 'bg-status-warning',
  critical: 'bg-destructive'
}

const ONE_DECIMAL: Intl.NumberFormatOptions = {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1
}

/** Cores with one decimal, written the way the UI language writes it. */
export function formatCores(cores: number): string {
  return uiNumberFormat(ONE_DECIMAL).format(cores)
}

export function cpuCoresText({ used, cores }: HostCpuCores, t: Translate): string {
  return t('resourceManager.hosts.coresInUse', '{{value0}} of {{value1}} cores in use', {
    value0: formatCores(used),
    value1: cores
  })
}

/** The CPU meter in cores; a sustained shortfall adds a hatched part and a plain sentence. */
export function HostCpuCoresMeter({
  cpu,
  tasks
}: {
  cpu: HostCpuCores
  /** What the tooltip says about tasks asking for CPU. */
  tasks?: string
}): React.JSX.Element {
  const t = useTranslate()
  const label = t('auto.components.status.bar.ResourceUsageStatusSegment.298f4be7f2', 'CPU')
  const value = cpuCoresText(cpu, t)
  const arriving = cpu.delivered ?? cpu.cores
  const missing = cpu.short ? cpu.cores - arriving : 0
  const share = (n: number): string => `${(n / cpu.cores) * 100}%`
  const tone = percentTone(arriving > 0 ? (cpu.used / arriving) * 100 : 0)
  const body = (
    <div className="col-span-full min-w-0" data-cpu-cores>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-2xs leading-4">
        <span className="shrink-0 text-muted-foreground">{label}</span>
        <span className="ml-auto font-medium tabular-nums text-foreground">{value}</span>
      </div>
      <div
        role="img"
        aria-label={`${label} ${value}`}
        className="mt-1 flex h-1 w-full overflow-hidden rounded-full bg-foreground/10"
      >
        <span className={USED_BAR_CLS[tone]} style={{ width: share(cpu.used) }} />
        {/* The free part is the track; a sustained shortfall hatches what never arrives. */}
        {cpu.short && (
          <span
            data-cores-missing
            className="ml-auto bg-[repeating-linear-gradient(135deg,currentColor_0_1px,transparent_1px_3px)] text-status-warning"
            style={{ width: share(missing) }}
          />
        )}
      </div>
      {cpu.short && (
        <p className="mt-1 flex items-start gap-1 text-2xs leading-4 text-status-warning-text">
          <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
          <span className="min-w-0">
            {t(
              'resourceManager.hosts.coresShort',
              'The server only delivers {{value0}} of the {{value1}} cores you pay for',
              { value0: formatCores(arriving), value1: cpu.cores }
            )}
          </span>
        </p>
      )}
    </div>
  )
  if (!tasks) {
    return body
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>{body}</TooltipTrigger>
      <TooltipContent side="top" sideOffset={4} className="max-w-64">
        {tasks}
      </TooltipContent>
    </Tooltip>
  )
}
