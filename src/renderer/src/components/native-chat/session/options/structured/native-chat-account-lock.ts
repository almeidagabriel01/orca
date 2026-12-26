import { useCallback } from 'react'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { AGENT_SESSION_TARGET_ACCOUNT_CAPABILITY } from '../../../../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

/** Why a chat's account can't be chosen now. `notReady`: the chat is being created or its host is out
 *  of reach. `serverOld`: its host can't take a choice. `started`: its host takes one only before
 *  the chat starts. */
export type NativeChatAccountLock = 'notReady' | 'serverOld' | 'started'

/** The reason a host's answer to "do you take this choice?" gives; none when it does. */
export function accountLockFor(
  capability: 'supported' | 'unsupported' | 'unknown'
): NativeChatAccountLock | undefined {
  return capability === 'supported'
    ? undefined
    : capability === 'unsupported'
      ? 'serverOld'
      : 'notReady'
}

/** Why the account of an agent picked for a chat's next message can't be chosen on its host. */
export function useTargetAccountLock(
  target: RuntimeClientTarget
): () => NativeChatAccountLock | undefined {
  const capability = useStructuredAgentSessionHostCapabilityState(
    target.kind === 'local' ? null : target,
    AGENT_SESSION_TARGET_ACCOUNT_CAPABILITY
  )
  const lock = target.kind === 'local' ? undefined : accountLockFor(capability)
  return useCallback(() => lock, [lock])
}
