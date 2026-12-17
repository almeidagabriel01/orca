import React from 'react'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'

const MAX_CLS = 'min-w-4 text-center text-2xs font-medium tabular-nums text-foreground'

/** The queue's maximum; where the host can go automatic, clicking it offers that. */
export function HeavyQueueSlotsMax({
  slots,
  label,
  auto,
  pending,
  onAuto
}: {
  slots: number
  label: string
  /** Undefined: the host cannot switch (older script or no controls). */
  auto: boolean | undefined
  pending: boolean
  onAuto: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const text = t('resourceManager.heavyQueue.slotsMax', 'max {{value0}}', { value0: slots })
  const tip = (
    <TooltipContent side="top" sideOffset={4} className="max-w-64">
      {auto
        ? t(
            'resourceManager.heavyQueue.slotsAutoTooltip',
            'Automatic from the machine’s cores and memory. {{value0}}',
            { value0: label }
          )
        : label}
    </TooltipContent>
  )
  if (auto === undefined) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={`cursor-default ${MAX_CLS}`}>{text}</span>
        </TooltipTrigger>
        {tip}
      </Tooltip>
    )
  }
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={pending}
              className={`rounded-sm px-0.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${MAX_CLS}`}
            >
              {text}
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        {tip}
      </Tooltip>
      <DropdownMenuContent align="end" className="w-fit">
        {/* A fixed number is chosen with - and +; unchecking has no number to offer. */}
        <DropdownMenuCheckboxItem checked={auto} onCheckedChange={() => !auto && onAuto()}>
          {t('resourceManager.heavyQueue.slotsAutoItem', 'Automatic')}
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
