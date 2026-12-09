import type React from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { HeavyJobScheduling } from '../../../../../../shared/diagnostics/process-stats-types'
import type { HostDecision } from '../../../../../../shared/job-scheduler/job-scheduler-types'
import type { ConfirmKind } from './resource-heavy-queue-row-menu'

const CHIP_CLS =
  'min-w-0 truncate whitespace-nowrap cursor-default rounded-sm border border-border px-1 text-3xs leading-4 text-muted-foreground'

function shortCommand(command: string): string {
  return command.length > 60 ? `${command.slice(0, 59)}…` : command
}

function hostDecisionOriginText(decision: HostDecision, t: Translate): string {
  switch (decision.source) {
    case 'learned': {
      const total = decision.macSuccesses + decision.macFailures
      return total > 0
        ? t('resourceManager.heavyQueue.hostDecisionLearned', 'learned {{value0}}/{{value1}}', {
            value0: decision.macSuccesses,
            value1: total
          })
        : t('resourceManager.heavyQueue.learned', 'learned')
    }
    case 'heuristic':
      return t('resourceManager.heavyQueue.hostDecisionHeuristic', 'first run')
    case 'exploration':
      return t('resourceManager.heavyQueue.hostDecisionExploration', 'testing')
    case 'manual':
      return t('resourceManager.heavyQueue.hostDecisionManual', 'manual rule')
  }
}

export function QueueRowSchedulerChip({
  scheduler
}: {
  scheduler: HeavyJobScheduling
}): React.JSX.Element {
  const t = useTranslate()
  const hostText =
    scheduler.host === 'mac'
      ? t('resourceManager.heavyQueue.hostMac', 'Mac')
      : t('resourceManager.heavyQueue.hostVps', 'VPS')
  const originText = scheduler.hostDecision
    ? hostDecisionOriginText(scheduler.hostDecision, t)
    : null
  const label = originText ? `${hostText} · ${originText}` : hostText
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={CHIP_CLS}
          data-queue-host
          data-queue-host-decision={scheduler.hostDecision?.source}
        >
          {label}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4} className="max-w-64">
        {originText
          ? t(
              'resourceManager.heavyQueue.hostDecisionTooltip',
              'Host choice: {{value0}}. {{value1}}',
              { value0: label, value1: scheduler.reason }
            )
          : scheduler.reason}
      </TooltipContent>
    </Tooltip>
  )
}

export function QueueRowConfirmBar({
  confirm,
  command,
  hostLabel,
  pending,
  onCancel,
  onConfirm
}: {
  confirm: ConfirmKind
  command: string
  hostLabel: string
  pending: boolean
  onCancel: () => void
  onConfirm: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      role="group"
      className="mt-1 ml-[1.125rem] flex flex-wrap items-center justify-end gap-1.5 rounded-md bg-muted/60 px-2 py-1"
    >
      {/* Why wrap: on a narrow card the buttons drop below the question instead of leaving the card. */}
      <span className="min-w-[12rem] flex-1 text-2xs text-foreground">
        {confirm === 'remove'
          ? t(
              'resourceManager.heavyQueue.removeQuestion',
              'Remove from the queue? The command stops waiting and fails.'
            )
          : confirm === 'stop'
            ? t(
                'resourceManager.heavyQueue.stopQuestion',
                'Stop {{value0}}? The worker that started it gets an error.',
                { value0: shortCommand(command) }
              )
            : t(
                'resourceManager.heavyQueue.startQuestion',
                'Start now in an extra slot? It runs beside the busy slots, even if {{value0}} is loaded.',
                { value0: hostLabel }
              )}
      </span>
      <Button size="xs" variant="ghost" onClick={onCancel}>
        {t('resourceManager.heavyQueue.keep', 'Keep')}
      </Button>
      <Button
        size="xs"
        variant={confirm === 'start' ? 'default' : 'destructive'}
        disabled={pending}
        onClick={onConfirm}
      >
        {confirm === 'remove'
          ? t('resourceManager.heavyQueue.removeConfirm', 'Remove')
          : confirm === 'stop'
            ? t('resourceManager.heavyQueue.stopConfirm', 'Stop')
            : t('resourceManager.heavyQueue.startConfirm', 'Start now')}
      </Button>
    </div>
  )
}

/** The row's status icon; a waiting row without a drag handle says why on hover. */
export function QueuePlaceIcon({
  icon: Icon,
  running,
  hint
}: {
  icon: LucideIcon
  running: boolean
  hint?: string
}): React.JSX.Element {
  return (
    <span className="flex shrink-0" title={hint}>
      <Icon className={cn('size-3', running && 'fill-current text-foreground')} aria-hidden />
    </span>
  )
}

export function QueueAction({
  label,
  icon: Icon,
  onClick,
  disabled
}: {
  label: string
  icon: LucideIcon
  onClick: () => void
  disabled: boolean
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon-xs"
          variant="muted-field-icon"
          disabled={disabled}
          onClick={onClick}
          aria-label={label}
          className="size-5"
        >
          <Icon />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
