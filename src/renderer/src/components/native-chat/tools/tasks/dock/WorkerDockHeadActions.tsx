import { useId } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'

/** What the chat's own untargeted stop ends, as its button names it. */
export type WorkerDockStopAllScope = 'all' | 'subagents-and-commands'

/** Stop all, for a provider that can only stop everything at once. It stops the chat's own
 *  subagents and commands, never orchestration workers, so with workers listed it says what it stops
 *  and that the workers keep running. */
function WorkerDockStopAll({
  stopAll,
  scope
}: {
  stopAll: { pending: boolean; onStop: () => void }
  scope: WorkerDockStopAllScope
}) {
  const t = useTranslate()
  const noteId = useId()
  const label =
    scope === 'subagents-and-commands'
      ? t(
          'components.native-chat.workerDock.stopSubagentsAndCommands',
          'Stop subagents and commands'
        )
      : t('components.native-chat.workerDock.stopAll', 'Stop all')
  const note =
    scope === 'all'
      ? null
      : t('components.native-chat.workerDock.workersKeepRunning', 'Workers keep running')
  return (
    <>
      <Button
        variant="ghost"
        size="xs"
        // Never cut: a long translation in a narrow pane wraps inside the button, right-aligned.
        className="my-1 h-auto min-h-6 min-w-0 shrink whitespace-normal text-right"
        title={note ?? undefined}
        aria-describedby={note ? noteId : undefined}
        aria-disabled={stopAll.pending}
        onClick={() => {
          if (!stopAll.pending) {
            stopAll.onStop()
          }
        }}
      >
        {stopAll.pending ? t('components.native-chat.workerDock.stopping', 'Stopping…') : label}
      </Button>
      {note ? (
        <span id={noteId} className="sr-only">
          {note}
        </span>
      ) : null}
    </>
  )
}

/** The open list's bulk actions, at the right of its header, drawn only when they apply: Dismiss
 *  once two or more ended rows can be hidden or acknowledged, and the chat's own Stop all. They never
 *  wrap onto two rows: when the header is too narrow for both labels, only Stop shows (ended rows
 *  keep their own Dismiss). A press aimed at a chip that opened under the pointer lands where the chip
 *  was, on the list's last rows, never up here. */
export function WorkerDockHeadActions({
  clearable,
  clearing,
  onClearAll,
  stopAll,
  stopAllScope = 'all'
}: {
  clearable: number
  clearing: boolean
  onClearAll: () => void
  stopAll?: { pending: boolean; onStop: () => void }
  stopAllScope?: WorkerDockStopAllScope
}) {
  const t = useTranslate()
  const showClear = clearable >= 2
  if (!showClear && !stopAll) {
    return null
  }
  return (
    <div
      data-worker-dock-actions=""
      className="flex min-w-0 shrink flex-nowrap items-center justify-end gap-1"
    >
      {showClear ? (
        <Button
          variant="ghost"
          size="xs"
          // Beside Stop in a header too narrow for both labels, the bulk Dismiss steps aside: every
          // ended row it would dismiss has its own Dismiss, and Stop's label is never cut.
          className={stopAll ? 'hidden shrink-0 @min-[25rem]/dock-header:inline-flex' : 'shrink-0'}
          aria-disabled={clearing}
          onClick={() => {
            if (!clearing) {
              onClearAll()
            }
          }}
        >
          {t('components.native-chat.workerDock.dismiss', 'Dismiss')}
        </Button>
      ) : null}
      {stopAll ? <WorkerDockStopAll stopAll={stopAll} scope={stopAllScope} /> : null}
    </div>
  )
}
