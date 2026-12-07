import type React from 'react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { HeavyJobScheduling } from '../../../../../../shared/diagnostics/process-stats-types'
import type { HostDecision } from '../../../../../../shared/job-scheduler/job-scheduler-types'
import type { ConfirmKind } from './resource-heavy-queue-row-menu'

const CHIP_CLS =
  'shrink-0 cursor-default rounded-sm border border-border px-1 text-3xs leading-4 text-muted-foreground'

function shortCommand(command: string): string {
  return command.length > 60 ? `${command.slice(0, 59)}…` : command
}

function hostDecisionChipText(decision: HostDecision, t: Translate): string {
  switch (decision.source) {
    case 'learned':
      return t(
        'resourceManager.heavyQueue.hostDecisionLearned',
        'learned ({{value0}}✓/{{value1}}✗ Mac)',
        { value0: decision.macSuccesses, value1: decision.macFailures }
      )
    case 'heuristic':
      return t('resourceManager.heavyQueue.hostDecisionHeuristic', 'initial heuristic')
    case 'exploration':
      return t('resourceManager.heavyQueue.hostDecisionExploration', 'exploration')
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
  const confidenceLabel =
    scheduler.confidence === 'high'
      ? t('resourceManager.heavyQueue.confidenceHigh', 'high')
      : scheduler.confidence === 'medium'
        ? t('resourceManager.heavyQueue.confidenceMedium', 'medium')
        : t('resourceManager.heavyQueue.confidenceLow', 'low')
  const decisionLabel = scheduler.hostDecision
    ? hostDecisionChipText(scheduler.hostDecision, t)
    : null
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={CHIP_CLS} data-queue-host>
            {scheduler.host === 'mac'
              ? t('resourceManager.heavyQueue.hostMac', 'Mac')
              : t('resourceManager.heavyQueue.hostVps', 'VPS')}
            {' · '}
            {scheduler.source === 'history'
              ? t('resourceManager.heavyQueue.learned', 'learned')
              : t('resourceManager.heavyQueue.defaultEstimate', 'default')}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4} className="max-w-64">
          {scheduler.source === 'history'
            ? t(
                'resourceManager.heavyQueue.learnedTooltip',
                'Estimate learned from past runs ({{value0}} confidence). {{value1}}',
                { value0: confidenceLabel, value1: scheduler.reason }
              )
            : t(
                'resourceManager.heavyQueue.defaultTooltip',
                'Estimate from the configured default ({{value0}} confidence). {{value1}}',
                { value0: confidenceLabel, value1: scheduler.reason }
              )}
        </TooltipContent>
      </Tooltip>
      {decisionLabel && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className={CHIP_CLS} data-queue-host-decision={scheduler.hostDecision?.source}>
              {decisionLabel}
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4} className="max-w-64">
            {t(
              'resourceManager.heavyQueue.hostDecisionTooltip',
              'Host choice: {{value0}}. {{value1}}',
              { value0: decisionLabel, value1: scheduler.reason }
            )}
          </TooltipContent>
        </Tooltip>
      )}
    </>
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
