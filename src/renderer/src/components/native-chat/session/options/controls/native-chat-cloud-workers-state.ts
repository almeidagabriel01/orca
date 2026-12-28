import type { AgentSessionCloudWorkers } from '#shared/agent-session/lifecycle/records/agent-session-person-choices'

/** The chat's own choice wins over the host's setting. Undefined while unknown, or where the host
 *  runs no cloud workers. */
export function nativeChatCloudWorkersOn(
  supported: boolean,
  chosen: AgentSessionCloudWorkers | undefined,
  byDefault: boolean | undefined
): boolean | undefined {
  if (!supported) {
    return undefined
  }
  return chosen === undefined ? byDefault : chosen === 'on'
}
