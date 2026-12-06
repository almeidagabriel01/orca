import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { useAppStore } from '@/store/index'
import { resolveAgentSessionLaunchRoute } from '@/lib/agent-session/launch/routing/agent-session-launch-plan'
import { notifyProjectChatFallback } from '@/lib/agent-session/launch/routing/project-chat-fallback-notice'
import type { QuickSubmitOptions } from './quick-creation-request'

type ResolveQuickLaunchRouteInput = {
  agent: TuiAgent | null
  options: QuickSubmitOptions | undefined
  repoId: string
  isGit: boolean
  hasEphemeralVm: boolean
  hostId: string | undefined
  prompt: string | undefined
  promptDelivery: 'draft' | 'auto-submit'
}

export function resolveQuickLaunchRoute(input: ResolveQuickLaunchRouteInput) {
  const { agent, options, repoId, isGit, hasEphemeralVm, hostId, prompt, promptDelivery } = input
  // Why: the verdict is persisted on the request as data and re-entered once the worktree exists.
  const launchWorkspace = {
    kind: isGit ? ('git-worktree' as const) : ('folder' as const),
    repoId,
    executionHostId: hasEphemeralVm ? 'runtime:pending-ephemeral-vm' : hostId
  }
  const agentLaunchRoute = !agent
    ? 'terminal-tui'
    : (options?.launchChoice?.route ??
      resolveAgentSessionLaunchRoute(useAppStore.getState(), {
        agent,
        workspace: launchWorkspace,
        prompt,
        promptDelivery
      }))
  // A Terminal picked in the composer is the user's own choice, not a fallback.
  if (agent && options?.launchChoice?.requestedSurface !== 'terminal') {
    notifyProjectChatFallback(
      useAppStore.getState(),
      { agent, workspace: launchWorkspace },
      agentLaunchRoute
    )
  }
  return agentLaunchRoute
}
