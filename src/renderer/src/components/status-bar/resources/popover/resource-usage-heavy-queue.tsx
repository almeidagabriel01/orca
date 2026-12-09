import React, { useContext, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { extractIpcErrorMessage } from '@/runtime/errors/ipc-error'
import type { HeavyCommandQueue } from '../../../../../../shared/diagnostics/process-stats-types'
import { isNativeQueuePid } from '../../../../../../shared/job-scheduler/queue-job-types'
import { useHostSectionCollapsed } from './resource-host-section'
import { SECTION_TITLE_CLS } from './resource-usage-metrics'
import {
  buildHeavyQueueView,
  heavyQueueOrderApplied,
  withHeavyQueueOrder
} from './resource-heavy-queue-view'
import { callHeavyQueueAction, useHeavyQueueActions } from './resource-heavy-queue-actions'
import { SortableQueueRows } from './resource-heavy-queue-sortable'
import { formatElapsed } from './resource-session-processes'
import { heavyQueueCapacityParts, heavyQueueTotalEtaMs } from './resource-heavy-job-wait-text'
import { QueueAction, QueueRow, type RowMoveHosts } from './resource-heavy-queue-row'
import {
  executeHeavyJobMove,
  heavyMoveTargets,
  heavyJobBlockersText,
  type HeavyMoveHost
} from './resource-heavy-job-move'
import { pickOverflowSuggestion } from './heavy-job-overflow-route'
import {
  heavyJobRouteKey,
  runHeavyJobRoute,
  setHeavyJobRouteNote
} from './resource-heavy-job-route'
import { HeavyJobMoveCheckContext } from './resource-heavy-queue-move-items'
import {
  heavyJobProject,
  QueuePriorityBar,
  useHeavyPriority
} from './resource-heavy-queue-priority'
import { QueueMacOffloadBar, type QueueOffloadOverride } from './resource-heavy-queue-offload'

const COLLAPSED_STORAGE_KEY = 'orca.resourceManager.heavyQueueCollapsed'
/** The Resource Manager offers up to this many slots; a host set higher by hand keeps its number. */
const MAX_OFFERED_SLOTS = 3
const ORDER_HOLD_MS = 30_000
const NO_HOSTS: readonly HeavyMoveHost[] = []

/** A host's vps-heavy queue inside its card: the summary and slot controls stay visible when folded. */
export function HostHeavyQueue({
  hostId,
  label,
  queue,
  movableHosts = NO_HOSTS,
  outsideCount = 0,
  offloadOverride
}: {
  hostId: string
  label: string
  queue: HeavyCommandQueue
  /** Every card whose queue can move jobs, this one included. */
  movableHosts?: readonly HeavyMoveHost[]
  outsideCount?: number
  offloadOverride?: QueueOffloadOverride
}): React.JSX.Element {
  const t = useTranslate()
  // Why: a reorder shows at once and holds until the host's order agrees, because a slow
  // host keeps serving the sample from before the move. It drops on failure.
  const [override, setOverride] = useState<number[] | null>(null)
  const [settled, setSettled] = useState(false)
  if (override && settled && heavyQueueOrderApplied(queue, override)) {
    setOverride(null)
  }
  useEffect(() => {
    if (!override || !settled) {
      return
    }
    // The host may never agree (its automatic order moved on): show the truth again.
    const timer = setTimeout(() => setOverride(null), ORDER_HOLD_MS)
    return () => clearTimeout(timer)
  }, [override, settled])
  const view = useMemo(
    () => buildHeavyQueueView(override ? withHeavyQueueOrder(queue, override) : queue),
    [queue, override]
  )
  const { run, runTask, pending, error } = useHeavyQueueActions(hostId)
  const priority = useHeavyPriority(hostId, queue, runTask)
  const reorder = (pid: number, toIndex: number): void => {
    const all = view.waiting.filter((row) => row.can.startNow).map((row) => row.job.pid)
    // Script and native rows are two queues: a drag stays inside its own.
    const order = all.filter((other) => isNativeQueuePid(other) === isNativeQueuePid(pid))
    const from = order.indexOf(pid)
    // A drop on the other queue's rows goes as far as its own queue reaches.
    toIndex = Math.max(0, Math.min(order.length - 1, toIndex - all.indexOf(order[0])))
    if (pending || from === -1 || toIndex === from) {
      return
    }
    const pids = order.filter((other) => other !== pid)
    pids.splice(toIndex, 0, pid)
    setOverride(pids)
    setSettled(false)
    runTask(
      async () => {
        try {
          // One absolute move: a job queued meanwhile cannot shift where the drop lands.
          await callHeavyQueueAction(hostId, { action: 'move-to', pid, position: toIndex + 1 })
        } catch (cause) {
          setOverride(null)
          throw cause
        }
        setSettled(true)
      },
      (message) =>
        t('resourceManager.heavyQueue.moveFailed', "Couldn't move it. {{value0}}", {
          value0: message
        })
    )
  }
  const source = queue.canMoveHost ? { id: hostId, label, queue } : null
  const moveHosts: RowMoveHosts = {
    source,
    targets: source ? heavyMoveTargets(hostId, movableHosts) : [],
    priorityOf: queue.controls
      ? (job) => {
          const project = heavyJobProject(job)
          const active = priority.projects.some((p) => p.name === project)
          return { project, active, toggle: () => priority.set(project, !active) }
        }
      : undefined,
    onMoveHost: (pid) => (target, plan) =>
      runTask(
        async () => {
          const blockers = source ? await executeHeavyJobMove(source, target, pid, plan) : []
          if (blockers.length > 0) {
            throw new Error(heavyJobBlockersText(blockers, t))
          }
        },
        (message) =>
          t(
            'resourceManager.heavyQueue.moveHostFailed',
            "Couldn't move it to {{value0}}. {{value1}}",
            {
              value0: target.label,
              value1: message
            }
          )
      )
  }
  const check = useContext(HeavyJobMoveCheckContext)
  // Why per card: jobs offered and tried here leave the line, whatever the run-host router did.
  const triedSuggested = useState(() => new Set<string>())[0]
  const suggestion = source ? pickOverflowSuggestion(source, movableHosts, triedSuggested) : null
  // One click is the owner's approval; jobs move one by one and a refusal becomes the row's note.
  const moveSuggested = (): void => {
    if (!source || !suggestion) {
      return
    }
    const { target, jobs } = suggestion
    runTask(
      async () => {
        for (const job of jobs) {
          await runHeavyJobRoute(
            { key: heavyJobRouteKey(hostId, job), source, target, job },
            triedSuggested,
            {
              check,
              execute: executeHeavyJobMove,
              note: setHeavyJobRouteNote,
              errorText: (cause) => extractIpcErrorMessage(cause, '')
            }
          )
        }
      },
      (message) => message
    )
  }
  const [collapsed, toggleCollapsed] = useHostSectionCollapsed(COLLAPSED_STORAGE_KEY, hostId)
  const setSlots = (slots: number): void =>
    run({ action: 'slots', slots }, (message) =>
      t('resourceManager.heavyQueue.slotsFailed', "Couldn't change the slots. {{value0}}", {
        value0: message
      })
    )
  const rows = [...view.running, ...view.moved, ...view.waiting]
  const full = view.busy >= view.slots && view.waiting.length > 0
  const capacity = queue.capacity ? heavyQueueCapacityParts(queue.capacity, t) : null
  const totalMs = heavyQueueTotalEtaMs(queue.jobs)
  const slotsLabel = t('resourceManager.heavyQueue.slots', 'Runs up to {{count}} at once', {
    count: view.slots,
    defaultValue_one: 'Runs one at a time'
  })
  return (
    <section
      className="@container/queue border-t border-border/60"
      aria-label={t('resourceManager.heavyQueue.title', 'Heavy command queue · {{value0}}', {
        value0: label
      })}
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 py-1.5 pl-2 pr-2 [grid-template-areas:'toggle_summary_stepper'] @max-[24rem]/queue:grid-cols-[minmax(0,1fr)_auto] @max-[24rem]/queue:[grid-template-areas:'toggle_stepper'_'summary_summary']">
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={!collapsed}
          aria-label={
            collapsed
              ? t('resourceManager.heavyQueue.expand', 'Expand heavy command queue')
              : t('resourceManager.heavyQueue.collapse', 'Collapse heavy command queue')
          }
          className="flex min-w-0 items-center gap-1 justify-self-start rounded-sm py-0.5 pr-1 text-muted-foreground [grid-area:toggle] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {collapsed ? (
            <ChevronRight className="size-3 shrink-0" aria-hidden />
          ) : (
            <ChevronDown className="size-3 shrink-0" aria-hidden />
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <span className={SECTION_TITLE_CLS}>
                {t('resourceManager.heavyQueue.heading', 'Heavy queue')}
              </span>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4} className="max-w-64">
              {t(
                'resourceManager.heavyQueue.tooltip',
                'Builds, tests and installs run through the heavy queue take turns for a few slots, so the machine is not overloaded.'
              )}
            </TooltipContent>
          </Tooltip>
        </button>
        <span className="min-w-0 text-2xs tabular-nums text-muted-foreground [grid-area:summary] @max-[24rem]/queue:pl-4">
          <span className={cn('font-medium', full ? 'text-foreground' : undefined)}>
            {t('resourceManager.heavyQueue.busy', '{{value0}}/{{value1}} busy', {
              value0: view.busy,
              value1: view.slots
            })}
          </span>
          {view.extra > 0 &&
            t('resourceManager.heavyQueue.busyExtra', ' + {{count}} extra', {
              count: view.extra
            })}
          {' · '}
          <span className={cn(view.waiting.length > 0 && 'font-medium text-foreground')}>
            {t('resourceManager.heavyQueue.waiting', '{{count}} waiting', {
              count: view.waiting.length
            })}
          </span>
          {totalMs !== null && totalMs > 0 && (
            <>
              {' · '}
              <span data-queue-total>
                {t('resourceManager.heavyQueue.totalEta', '~{{value0}} to clear', {
                  value0: formatElapsed(totalMs)
                })}
              </span>
            </>
          )}
          {capacity && (
            <>
              {' · '}
              <span className={cn(capacity.low && 'font-medium text-status-warning-text')}>
                {capacity.free}
              </span>
              {` · ${capacity.cpu}`}
            </>
          )}
        </span>
        <div
          className="flex shrink-0 items-center gap-0.5 [grid-area:stepper]"
          role="group"
          aria-label={slotsLabel}
        >
          {view.controls && (
            <QueueAction
              label={t('resourceManager.heavyQueue.fewerSlots', 'Allow one fewer')}
              icon={Minus}
              disabled={pending || view.slots <= 1}
              onClick={() => setSlots(view.slots - 1)}
            />
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="min-w-4 cursor-default text-center text-2xs font-medium tabular-nums text-foreground">
                {t('resourceManager.heavyQueue.slotsMax', 'max {{value0}}', {
                  value0: view.slots
                })}
              </span>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {slotsLabel}
            </TooltipContent>
          </Tooltip>
          {view.controls && (
            <QueueAction
              label={t('resourceManager.heavyQueue.moreSlots', 'Allow one more')}
              icon={Plus}
              disabled={pending || view.slots >= MAX_OFFERED_SLOTS}
              onClick={() => setSlots(view.slots + 1)}
            />
          )}
        </div>
      </div>
      {!collapsed && <QueueMacOffloadBar hostId={hostId} override={offloadOverride} />}
      {!collapsed && (
        <QueuePriorityBar priority={priority} local={hostId === 'local'} pending={pending} />
      )}
      {!collapsed && suggestion && (
        <div
          data-queue-suggestion
          className="flex items-center gap-2 px-3 pb-1.5 text-2xs text-muted-foreground"
        >
          <span className="min-w-0 flex-1 break-words">
            {t(
              'resourceManager.heavyQueue.suggestMove',
              '{{count}} jobs can run on {{value0}} now',
              {
                count: suggestion.jobs.length,
                value0: suggestion.target.label,
                defaultValue_one: '1 job can run on {{value0}} now'
              }
            )}
          </span>
          <Button variant="outline" size="xs-compact" disabled={pending} onClick={moveSuggested}>
            {t('resourceManager.heavyQueue.suggestMoveAction', 'Move {{value0}} to {{value1}}', {
              value0: suggestion.jobs.length,
              value1: suggestion.target.label
            })}
          </Button>
        </div>
      )}
      {!collapsed && rows.length > 0 && (
        <SortableQueueRows
          rows={rows}
          pending={pending}
          onReorder={reorder}
          renderRow={(row, drag) => (
            <QueueRow
              key={row.job.pid}
              hostId={hostId}
              row={row}
              hostLabel={label}
              pending={pending}
              run={run}
              moveHosts={moveHosts}
              fitsOn={
                suggestion?.jobs.some((j) => j.pid === row.job.pid)
                  ? t('resourceManager.heavyQueue.fitsOn', 'fits on {{value0}}', {
                      value0: suggestion.target.label
                    })
                  : undefined
              }
              drag={drag}
              onStep={
                drag
                  ? (delta) =>
                      reorder(
                        row.job.pid,
                        view.waiting
                          .filter((other) => other.can.startNow)
                          .findIndex((other) => other.job.pid === row.job.pid) + delta
                      )
                  : undefined
              }
            />
          )}
        />
      )}
      {!collapsed && rows.length === 0 && (
        <p className="px-3 pb-2 text-2xs text-muted-foreground">
          {outsideCount > 0
            ? t(
                'resourceManager.heavyQueue.emptyOutside',
                'Nothing queued. {{count}} heavy processes run outside the queue.',
                {
                  count: outsideCount,
                  defaultValue_one: 'Nothing queued. 1 heavy process runs outside the queue.'
                }
              )
            : t('resourceManager.heavyQueue.empty', 'Nothing running or waiting.')}
        </p>
      )}
      {error && (
        <p role="alert" className="px-3 pb-2 text-2xs text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}
