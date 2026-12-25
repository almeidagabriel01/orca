import React from 'react'
import { X } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { useLiveRuntimePaneTitles } from '@/store/keyed-subscriptions/use-keyed-store-hooks'
import { readLiveRuntimePaneTitles } from '@/store/keyed-subscriptions/live-tab-title-store'
import type { UnifiedSessionRow } from '../workspace-attribution/resource-usage-merge-types'
import { firstRuntimePaneTitle } from '../workspace-attribution/resource-session-labels'
import { ROW_ACTION_BUTTON_CLS } from './resource-usage-metrics'
import { RuntimePaneTitlesContext } from './resource-usage-runtime-pane-titles'

/** The row's label as shown now, read when an action needs it. */
function currentLabel(session: UnifiedSessionRow): string {
  const tabId = session.liveTitleTabId
  const liveTitle = tabId
    ? firstRuntimePaneTitle(
        readLiveRuntimePaneTitles(useAppStore.getState().runtimePaneTitlesByTabId, tabId)
      )
    : undefined
  return liveTitle || session.label
}

/** The row's × beside its metrics; named after the row as drawn, so it reads "End zsh". */
export function SessionKillButton({
  name,
  session,
  onKill
}: {
  name: string
  session: UnifiedSessionRow
  onKill: (session: UnifiedSessionRow) => void
}): React.JSX.Element {
  const t = useTranslate()
  const label = t('resourceManager.pty.endNamed', 'End {{terminal}}', { terminal: name })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          // Why: the clickable row turns Enter/Space into navigation; the × must handle its own keys.
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            const current = currentLabel(session)
            onKill(current === session.label ? session : { ...session, label: current })
          }}
          className={ROW_ACTION_BUTTON_CLS}
          aria-label={label}
        >
          <X className="size-3" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4} className="z-[70]">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export function useLiveSessionTitle(tabId: string, fallback: string): string {
  const baseline = React.useContext(RuntimePaneTitlesContext)[tabId]
  return firstRuntimePaneTitle(useLiveRuntimePaneTitles(tabId, baseline)) || fallback
}

/** Only live-titled rows read the title map, so other rows skip title churn. */
export function LiveTitleKillButton({
  tabId,
  session,
  onKill
}: {
  tabId: string
  session: UnifiedSessionRow
  onKill: (session: UnifiedSessionRow) => void
}): React.JSX.Element {
  const name = useLiveSessionTitle(tabId, session.label)
  return <SessionKillButton name={name} session={session} onKill={onKill} />
}
