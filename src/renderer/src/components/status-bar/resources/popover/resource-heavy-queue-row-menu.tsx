import React from 'react'
import { Copy, FolderOpen, MoreHorizontal, Pause, Play, Square, Star, X, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import { isNativeQueuePid } from '../../../../../../shared/job-scheduler/queue-job-types'
import type { HeavyQueueRow } from './resource-heavy-queue-view'
import { QueueMenuItem } from './resource-heavy-queue-row-menu-item'
import type { RowPriority } from './resource-heavy-queue-priority'
import type { HeavyMoveHost } from './resource-heavy-job-move'
import { RunOnHostItems, type HeavyJobMoveRequest } from './resource-heavy-queue-move-items'

export type ConfirmKind = 'start' | 'remove' | 'stop'

/** Every row's full action list, also the only way in on a narrow card. Off actions say why. */
export function QueueRowMenu({
  hostId,
  row,
  pending,
  onConfirm,
  moveSource,
  moveTargets,
  onMoveHost,
  onPauseToggle,
  priority
}: {
  hostId: string
  row: HeavyQueueRow
  pending: boolean
  onConfirm: (kind: ConfirmKind) => void
  /** This host when its queue can move jobs, with the other hosts that can take them. */
  moveSource: HeavyMoveHost | null
  moveTargets: readonly HeavyMoveHost[]
  onMoveHost: HeavyJobMoveRequest
  onPauseToggle: () => void
  priority?: RowPriority
}): React.JSX.Element {
  const t = useTranslate()
  const { job, can } = row
  const waiting = job.status === 'waiting'
  const readOnly = t(
    'resourceManager.heavyQueue.reasonReadOnly',
    "This host's queue can't be changed from here"
  )
  const outsideOrder = t(
    'resourceManager.heavyQueue.reasonOutsideOrder',
    'Started through flock, outside the queue order'
  )
  // Why one reason per row: a read-only host or a flock job can't be started out of turn either way.
  const orderReason = !can.remove ? readOnly : !can.startNow ? outsideOrder : null
  const label = t('resourceManager.heavyQueue.actions', 'Queue actions')
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-xs"
              variant="muted-field-icon"
              disabled={pending}
              aria-label={label}
              data-queue-menu
            >
              <MoreHorizontal className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {label}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-60">
        {waiting && (
          <>
            {orderReason && (
              <div className="px-2 py-1.5 text-2xs text-muted-foreground">{orderReason}</div>
            )}
            <QueueMenuItem
              icon={Zap}
              label={t('resourceManager.heavyQueue.startNow', 'Start now…')}
              quiet
              reason={orderReason}
              onSelect={() => onConfirm('start')}
            />
            <DropdownMenuSeparator />
          </>
        )}
        {moveSource && moveTargets.length > 0 && job.status !== 'moved' && (
          <>
            <RunOnHostItems
              source={moveSource}
              targets={moveTargets}
              job={job}
              onMove={onMoveHost}
            />
            <DropdownMenuSeparator />
          </>
        )}
        {priority && (
          <QueueMenuItem
            icon={Star}
            label={
              priority.active
                ? t(
                    'resourceManager.heavyQueue.priorityRemove',
                    'Remove priority from {{value0}}',
                    {
                      value0: priority.project
                    }
                  )
                : t('resourceManager.heavyQueue.priorityOn', 'Prioritize project {{value0}}', {
                    value0: priority.project
                  })
            }
            reason={null}
            onSelect={priority.toggle}
          />
        )}
        <QueueMenuItem
          icon={Copy}
          label={t('resourceManager.sessionProcesses.copy', 'Copy command')}
          reason={null}
          onSelect={() => void window.api.ui.writeClipboardText(job.command)}
        />
        <QueueMenuItem
          icon={FolderOpen}
          label={t('resourceManager.heavyQueue.openFolder', 'Open folder')}
          reason={
            hostId === 'local'
              ? null
              : t(
                  'resourceManager.heavyQueue.reasonRemoteFolder',
                  'The folder is on another machine'
                )
          }
          onSelect={() => void window.api.shell.openPath(job.cwd, LOCAL_EXECUTION_HOST_ID)}
        />
        <DropdownMenuSeparator />
        {job.status === 'running' && !isNativeQueuePid(job.pid) && (
          <QueueMenuItem
            icon={job.pausedAt ? Play : Pause}
            label={
              job.pausedAt
                ? t('resourceManager.heavyQueue.resume', 'Resume')
                : t('resourceManager.heavyQueue.pause', 'Pause')
            }
            reason={
              can.stop
                ? null
                : t(
                    'resourceManager.heavyQueue.reasonCantStop',
                    "This host's heavy queue can't stop commands; update it"
                  )
            }
            onSelect={onPauseToggle}
          />
        )}
        {!waiting ? (
          <QueueMenuItem
            icon={Square}
            label={t('resourceManager.heavyQueue.stop', 'Stop…')}
            reason={
              can.stop
                ? null
                : t(
                    'resourceManager.heavyQueue.reasonCantStop',
                    "This host's heavy queue can't stop commands; update it"
                  )
            }
            destructive
            onSelect={() => onConfirm('stop')}
          />
        ) : (
          <QueueMenuItem
            icon={X}
            label={t('resourceManager.heavyQueue.remove', 'Remove from queue…')}
            reason={can.remove ? null : readOnly}
            destructive
            onSelect={() => onConfirm('remove')}
          />
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
