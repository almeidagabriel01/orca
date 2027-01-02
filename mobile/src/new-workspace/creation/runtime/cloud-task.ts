import type { AgentLaunchPrompt } from '#shared/agent-launch/contracts/agent-launch-intent'
import { toTaskItem } from '../../source-selection/composer-work-item-task'
import type { useMobileComposerSource } from '../../source-selection/use-mobile-composer-source'
import { taskPrompt } from '../source-workspace-create'

/** What a cloud chat starts on: the typed task, sent, or only the picked item's link, as a draft. */
export function cloudTask(
  selection: ReturnType<typeof useMobileComposerSource>['createSelection'] | undefined,
  repoId: string,
  typed: string | undefined
): AgentLaunchPrompt | undefined {
  const link =
    selection?.kind === 'work-item' ? toTaskItem(selection.item, repoId).source.url?.trim() : ''
  return taskPrompt(typed, link)
}
