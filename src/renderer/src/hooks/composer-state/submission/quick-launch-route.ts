import { notifyProjectChatFallback } from '@/lib/agent-session/launch/routing/project-chat-fallback-notice'
import { quickLaunchRoutes } from './quick-creation-request'

export function quickLaunchRoutesWithNotice(
  store: Parameters<typeof notifyProjectChatFallback>[0],
  input: Parameters<typeof quickLaunchRoutes>[1]
): ReturnType<typeof quickLaunchRoutes> {
  const launch = quickLaunchRoutes(store, input)
  const { agent, choice, workspace } = input
  // A Terminal picked in the composer is the user's own choice, not a fallback.
  if (agent && choice?.requestedSurface !== 'terminal') {
    notifyProjectChatFallback(store, { agent, workspace }, launch.agentLaunchRoute)
  }
  return launch
}
