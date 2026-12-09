import type React from 'react'
import { useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { ArrowRight, Hourglass, Play, X, Zap, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { HeavyQueueAction } from '../../../../../../shared/rpc-contract/diagnostics-params'
import { isNativeQueuePid } from '../../../../../../shared/job-scheduler/queue-job-types'
import type { HeavyQueueRow } from './resource-heavy-queue-view'
import { formatElapsed } from './resource-session-processes'
import { CopyCommand } from './resource-usage-session-processes'
import { QueueRowMenu, type ConfirmKind } from './resource-heavy-queue-row-menu'
import type { HeavyMoveHost } from './resource-heavy-job-move'
import type { RowPriority } from './resource-heavy-queue-priority'
import type { HeavyJobMoveRequest } from './resource-heavy-queue-move-items'
import { QueueRowHostNote } from './resource-heavy-queue-host-note'
import { MetricPair } from './resource-usage-metrics'
import { MiddleEllipsisLabel } from '@/components/new-workspace/run-target/MiddleEllipsisLabel'
import {
  heavyJobEtaLabel,
  heavyJobEtaTooltip,
  heavyJobWaitText
} from './resource-heavy-job-wait-text'
import { pausedText, pauseToggle } from './resource-heavy-queue-pause'
import { QueueRowConfirmBar, QueueRowSchedulerChip } from './resource-heavy-queue-row-parts'

const CHIP_CLS =
  'shrink-0 cursor-default rounded-sm border border-border px-1 text-3xs leading-4 text-muted-foreground'

/** What a row needs to offer "Run on <host>"; source is null when this host's queue can't move jobs. */
export type RowMoveHosts = {
  source: HeavyMoveHost | null
  targets: readonly HeavyMoveHost[]
  onMoveHost: (pid: number) => HeavyJobMoveRequest
  /** The row's project priority switch; absent where the host cannot set it. */
  priorityOf?: (job: HeavyQueueRow['job']) => RowPriority
}

/** A sortable waiter's handle and drop line; plain rows get none. */
export type QueueRowDrag = {
  rowRef: Ref<HTMLLIElement>
  rowStyle: CSSProperties
  grip: ReactNode
  dragging: boolean
  insertion: 'before' | 'after' | undefined
}

export type RunAction = (action: HeavyQueueAction, failure: (message: string) => string) => void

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

/** Wide cards show start now and remove as icons; every row keeps the ⋯ menu. Moving is drag or Alt+Up/Down. */
function RowActions({
  hostId,
  row,
  pending,
  onConfirm,
  onPauseToggle,
  moveHosts
}: {
  hostId: string
  row: HeavyQueueRow
  pending: boolean
  onConfirm: (kind: ConfirmKind) => void
  onPauseToggle: () => void
  moveHosts: RowMoveHosts
}): React.JSX.Element {
  const t = useTranslate()
  const { pid } = row.job
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      {/* Why invisible, not absent: rows without these actions keep their ⋯ in the same column. */}
      <div className="hidden items-center @[24rem]/queue:flex">
        <div className={cn('flex items-center', !row.can.startNow && 'invisible')}>
          <QueueAction
            label={t('resourceManager.heavyQueue.startNow', 'Start now…')}
            icon={Zap}
            disabled={pending}
            onClick={() => onConfirm('start')}
          />
        </div>
        <div className={cn(!row.can.remove && 'invisible')}>
          <QueueAction
            label={t('resourceManager.heavyQueue.remove', 'Remove from queue…')}
            icon={X}
            disabled={pending}
            onClick={() => onConfirm('remove')}
          />
        </div>
      </div>
      <QueueRowMenu
        hostId={hostId}
        row={row}
        pending={pending}
        onConfirm={onConfirm}
        onPauseToggle={onPauseToggle}
        moveSource={isNativeQueuePid(pid) ? null : moveHosts.source}
        moveTargets={isNativeQueuePid(pid) ? [] : moveHosts.targets}
        onMoveHost={moveHosts.onMoveHost(pid)}
        priority={moveHosts.priorityOf?.(row.job)}
      />
    </div>
  )
}

export function QueueRow({
  hostId,
  row,
  hostLabel,
  pending,
  run,
  moveHosts,
  drag,
  onStep,
  fitsOn
}: {
  hostId: string
  row: HeavyQueueRow
  hostLabel: string
  pending: boolean
  run: RunAction
  moveHosts: RowMoveHosts
  drag?: QueueRowDrag
  /** Alt+Up / Alt+Down anywhere in a sortable row moves it one place. */
  onStep?: (delta: -1 | 1) => void
  fitsOn?: string
}): React.JSX.Element {
  const t = useTranslate()
  const [expanded, setExpanded] = useState(false)
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null)
  const { job } = row
  const running = job.status === 'running'
  const moved = job.status === 'moved'
  const Icon = running ? Play : moved ? ArrowRight : Hourglass
  const where = moved
    ? t('resourceManager.heavyQueue.moved', 'Moved')
    : running
      ? job.extra
        ? t('resourceManager.heavyQueue.extraSlot', 'Extra slot')
        : job.slot !== null
          ? t('resourceManager.heavyQueue.slot', 'Slot {{value0}}', {
              value0: job.slot
            })
          : t('resourceManager.heavyQueue.running', 'Running')
      : t('resourceManager.heavyQueue.position', '#{{value0}}', {
          value0: row.position
        })
  const elapsed = formatElapsed(row.elapsedMs)
  // 0 is "now" while waiting and "overdue" while running: neither is worth a column.
  const eta = job.etaS ? `~${formatElapsed(job.etaS * 1000)}` : null
  const waitText =
    job.status === 'waiting'
      ? heavyJobWaitText(row, t)
      : job.pausedAt
        ? pausedText(job, t)
        : job.extStopped
          ? t(
              'resourceManager.heavyQueue.stoppedOutside',
              'Stopped from outside the queue (SIGSTOP): it keeps its memory and its slot'
            )
          : (job.scheduler?.reason ?? null)
  // Won't use resources of its own: a dedupe follower, or a job holding a slot without CPU.
  const dimmed = Boolean(job.dedupeOf) || job.idle === true
  const confirmRun = (): void => {
    setConfirm(null)
    if (confirm === 'remove') {
      run({ action: 'cancel', pid: job.pid }, (message) =>
        t('resourceManager.heavyQueue.removeFailed', "Couldn't remove it. {{value0}}", {
          value0: message
        })
      )
    } else if (confirm === 'stop') {
      run({ action: 'stop', pid: job.pid }, (message) =>
        t('resourceManager.heavyQueue.stopFailed', "Couldn't stop it. {{value0}}", {
          value0: message
        })
      )
    } else if (confirm === 'start') {
      run({ action: 'run-now', pid: job.pid, extra: true }, (message) =>
        t('resourceManager.heavyQueue.startFailed', "Couldn't start it. {{value0}}", {
          value0: message
        })
      )
    }
  }
  const togglePause = (): void => {
    const toggle = pauseToggle(job, t)
    run(toggle.action, toggle.failure)
  }
  return (
    <li
      data-queue-row
      ref={drag?.rowRef}
      style={drag?.rowStyle}
      onKeyDown={(event) => {
        // Why contains: keys from the portaled ⋯ menu bubble here through React.
        const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
        if (
          !onStep ||
          !event.altKey ||
          !step ||
          !(event.target instanceof Node && event.currentTarget.contains(event.target))
        ) {
          return
        }
        event.preventDefault()
        if (pending) {
          return
        }
        const focused = document.activeElement
        onStep(step)
        // React moves this node to its new place, which drops focus on the way down.
        requestAnimationFrame(() => focused instanceof HTMLElement && focused.focus())
      }}
      className={cn(
        'group/procrow relative py-1 pl-3 pr-2',
        drag?.dragging && 'rounded-md bg-accent shadow-xs'
      )}
    >
      {drag?.insertion && (
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-2 h-0.5 rounded-full bg-primary',
            drag.insertion === 'before' ? 'top-0' : 'bottom-0'
          )}
        />
      )}
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1.5 [grid-template-areas:'main_actions'_'place_place'_'wait_wait'_'cmd_cmd']",
          dimmed && 'opacity-60'
        )}
      >
        <div className="flex min-h-5 min-w-0 flex-nowrap items-center gap-x-1.5 overflow-hidden text-2xs text-muted-foreground [grid-area:main]">
          {drag?.grip ?? (
            <Icon
              className={cn('size-3 shrink-0', running && 'fill-current text-foreground')}
              aria-hidden
            />
          )}
          <span
            className={cn(
              'w-11 shrink-0 truncate tabular-nums @[24rem]/queue:w-14',
              running ? 'text-foreground' : 'text-muted-foreground'
            )}
          >
            {where}
          </span>
          {row.elapsedFromQueue ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="w-8 shrink-0 cursor-default whitespace-nowrap tabular-nums @[24rem]/queue:w-10">
                  ≤ {elapsed}
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4} className="max-w-64">
                {t(
                  'resourceManager.heavyQueue.directElapsed',
                  'Started through flock directly, so this counts from when it asked for the slot.'
                )}
              </TooltipContent>
            </Tooltip>
          ) : (
            <span className="w-8 shrink-0 whitespace-nowrap tabular-nums @[24rem]/queue:w-10">
              {elapsed}
            </span>
          )}
          {eta && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="shrink-0 cursor-default whitespace-nowrap tabular-nums">
                  {heavyJobEtaLabel(job, eta, t)}
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4} className="max-w-64">
                {heavyJobEtaTooltip(job, eta, t)}
              </TooltipContent>
            </Tooltip>
          )}
          {job.scheduler && <QueueRowSchedulerChip scheduler={job.scheduler} />}
          {job.direct && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className={CHIP_CLS}>{t('resourceManager.heavyQueue.direct', 'flock')}</span>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4} className="max-w-64">
                {t(
                  'resourceManager.heavyQueue.directTooltip',
                  'Started through flock directly, outside the queue order: it cannot be moved, only removed while it waits.'
                )}
              </TooltipContent>
            </Tooltip>
          )}
          {job.idle && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className={CHIP_CLS}>{t('resourceManager.heavyQueue.idle', 'idle')}</span>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4} className="max-w-64">
                {t(
                  'resourceManager.heavyQueue.idleTooltip',
                  'No CPU use for 15 minutes or more while holding a slot; it may be stuck.'
                )}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        <div className="flex min-w-0 items-center justify-between gap-2 [grid-area:place]">
          <div
            data-queue-place
            className="flex min-w-0 flex-1 pl-[1.125rem] text-2xs font-medium text-foreground"
            title={job.cwd}
          >
            <MiddleEllipsisLabel text={row.place} />
          </div>
          {job.cpu !== undefined && job.memory !== undefined && (
            <MetricPair cpu={job.cpu} memory={job.memory} size="small" flagHeavy />
          )}
        </div>
        <div className="[grid-area:actions]">
          <RowActions
            hostId={hostId}
            row={row}
            pending={pending}
            onConfirm={setConfirm}
            onPauseToggle={togglePause}
            moveHosts={moveHosts}
          />
        </div>
        {(waitText || fitsOn) && (
          <p
            data-queue-wait
            className="min-w-0 truncate pl-[1.125rem] text-2xs text-muted-foreground [grid-area:wait]"
            title={waitText ?? undefined}
          >
            {waitText}
            {fitsOn && (
              <span className="ml-1.5 rounded-sm bg-muted px-1 text-foreground">{fitsOn}</span>
            )}
          </p>
        )}
        <div className="flex min-w-0 items-start gap-1 pl-[1.125rem] [grid-area:cmd]">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-queue-command
                onClick={() => setExpanded((value) => !value)}
                aria-expanded={expanded}
                aria-description={
                  expanded
                    ? t('resourceManager.heavyQueue.collapseCommand', 'Show less of the command')
                    : t('resourceManager.heavyQueue.expandCommand', 'Show the whole command')
                }
                className={cn(
                  'min-w-0 flex-1 rounded-sm text-left font-mono text-3xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  // One line before it cuts; a click shows all of it.
                  expanded ? 'whitespace-pre-wrap break-words' : 'truncate'
                )}
              >
                {job.command}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4} className="max-w-80 break-all">
              <span className="font-mono">{job.command}</span>
            </TooltipContent>
          </Tooltip>
          <CopyCommand command={job.command} />
        </div>
      </div>
      <QueueRowHostNote hostId={hostId} hostLabel={hostLabel} job={job} />
      {confirm && (
        <QueueRowConfirmBar
          confirm={confirm}
          command={job.command}
          hostLabel={hostLabel}
          pending={pending}
          onCancel={() => setConfirm(null)}
          onConfirm={confirmRun}
        />
      )}
    </li>
  )
}
