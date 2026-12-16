import React from 'react'
import { X } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import { resolveSchedulerSettings } from '../../../../../../shared/job-scheduler/job-scheduler-settings'
import type {
  HeavyCommandJob,
  HeavyCommandQueue
} from '../../../../../../shared/diagnostics/process-stats-types'
import { callHeavyQueueAction, type useHeavyQueueActions } from './resource-heavy-queue-actions'

/** What a row's menu needs to turn its project's priority on or off. */
export type RowPriority = { project: string; active: boolean; toggle: () => void }

/** The project a job belongs to, as the host's queue names it (workspaces/<repo>/..., else the folder). */
export function heavyJobProject(job: HeavyCommandJob): string {
  if (job.projectPriority) {
    return job.projectPriority
  }
  const parts = job.cwd.split('/').filter(Boolean)
  const at = parts.lastIndexOf('workspaces')
  return (at !== -1 && parts[at + 1] ? parts[at + 1] : parts.at(-1)) ?? ''
}

export type HeavyPriority = {
  /** Projects first in line, with the script's "pause others" state. */
  projects: { name: string; pauseOthers: boolean }[]
  set: (project: string, on: boolean, pauseOthers?: boolean) => void
}

/** Settings (this computer) and the host's script (any host) say which projects go first. */
export function useHeavyPriority(
  hostId: string,
  queue: HeavyCommandQueue,
  runTask: ReturnType<typeof useHeavyQueueActions>['runTask']
): HeavyPriority {
  const t = useTranslate()
  const settings = useAppStoreKey('settings')
  const updateSettings = appStoreActions.updateSettings
  const local = hostId === 'local'
  const resolved = resolveSchedulerSettings(settings?.jobScheduler)
  const byName = new Map(
    (queue.priorityProjects ?? []).map((p) => [p.name, p.pauseOthers] as const)
  )
  if (local) {
    for (const name of resolved.projectPriorities) {
      byName.set(name, byName.get(name) ?? false)
    }
  }
  const set: HeavyPriority['set'] = (project, on, pauseOthers = false) =>
    runTask(
      async () => {
        const names = resolved.projectPriorities.filter((name) => name !== project)
        const saved = local
          ? updateSettings({
              jobScheduler: { ...resolved, projectPriorities: on ? [...names, project] : names }
            })
          : Promise.resolve()
        // The script makes it count now; the panel's mirror of the setting only lands at the next plan.
        const script = callHeavyQueueAction(
          hostId,
          on
            ? { action: 'priority-set', project, pauseOthers: local && pauseOthers }
            : { action: 'priority-clear', project }
        )
        const [, scripted] = await Promise.allSettled([saved, script])
        if (scripted.status === 'rejected' && !local) {
          throw scripted.reason
        }
      },
      (message) =>
        t('resourceManager.heavyQueue.priorityFailed', "Couldn't change the priority. {{value0}}", {
          value0: message
        })
    )
  return { projects: [...byName].map(([name, pauseOthers]) => ({ name, pauseOthers })), set }
}

/** One chip per prioritized project, to turn it off; "pause others" only on this computer. */
export function QueuePriorityBar({
  priority,
  local,
  pending
}: {
  priority: HeavyPriority
  local: boolean
  pending: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  if (priority.projects.length === 0) {
    return null
  }
  return (
    <div
      data-queue-priority
      className="flex flex-col gap-1 border-t border-border/40 px-3 py-1.5 text-2xs"
    >
      {priority.projects.map(({ name, pauseOthers }) => (
        <div key={name} className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1 rounded-sm border border-border px-1 leading-4 text-foreground">
            <span className="min-w-0 truncate font-medium">
              {t('resourceManager.heavyQueue.priorityChip', 'Priority: {{value0}}', {
                value0: name
              })}
            </span>
            <button
              type="button"
              disabled={pending}
              onClick={() => priority.set(name, false)}
              aria-label={t(
                'resourceManager.heavyQueue.priorityOff',
                'Turn off priority for {{value0}}',
                { value0: name }
              )}
              className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <X className="size-3" aria-hidden />
            </button>
          </span>
          {local && (
            <Tooltip>
              <TooltipTrigger asChild>
                <label className="flex cursor-pointer items-center gap-2 text-muted-foreground">
                  <Switch
                    size="compact"
                    checked={pauseOthers}
                    disabled={pending}
                    onCheckedChange={(next) => priority.set(name, true, next)}
                  />
                  {t('resourceManager.heavyQueue.priorityPauseOthers', 'Pause others')}
                </label>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4} className="max-w-64">
                {t(
                  'resourceManager.heavyQueue.priorityPauseOthersHint',
                  'While {{value0}} has jobs, other running jobs pause. They resume on their own when it has none. Deploys and releases never pause.',
                  { value0: name }
                )}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      ))}
    </div>
  )
}
