import type { StructuredAgentSessionRuntimeDeps } from '../../agent-session/installation/structured-agent-session-runtime-contract'
import type { StructuredAgentRuntimeMetadata } from '../../agent-session/installation/structured-agent-runtime-registration-types'
import {
  isLegacyAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import {
  classifyPreparedCodexLaunchAccount,
  type CodexPreparedLaunchAccount
} from '../../../codex/structured/launch/codex-structured-launch-account'

export type StructuredAgentLaunchAccountDeps = Required<
  Pick<
    StructuredAgentSessionRuntimeDeps,
    'launchAccountHome' | 'prepareLaunchAccountHome' | 'launchAccountChoice'
  >
>

/** Decides which resolver purpose reads a chat's launch account home, or null when the agent keeps
 *  the account its chat was created on. `switch` always resolves the fresh segment's initial home. */
export async function launchAccountHomeReadPurpose(
  metadata: Pick<
    StructuredAgentRuntimeMetadata,
    'followsSelectionBeforeFirstTurn' | 'launchFollowsSelection'
  > | null,
  providerHandleCount: number,
  purpose: 'read' | 'identity' | 'switch',
  launchEnv: Record<string, string>
): Promise<'read' | 'identity' | 'catalog' | null> {
  const beforeFirstTurn =
    metadata?.followsSelectionBeforeFirstTurn === true && providerHandleCount === 0
  if (
    purpose !== 'switch' &&
    !beforeFirstTurn &&
    !(await metadata?.launchFollowsSelection?.(launchEnv))
  ) {
    return null
  }
  return beforeFirstTurn ? 'catalog' : purpose === 'switch' ? 'identity' : purpose
}

/** A host Codex home prepared for a start, labelled with the account it runs on; other homes pass through. */
export function classifyPreparedLaunchHome(
  home: AgentSessionAccountHome | null,
  { provider, location }: Pick<AgentSessionRecord, 'provider' | 'location'>,
  hostIdBefore: string | null | undefined,
  settings: Parameters<typeof classifyPreparedCodexLaunchAccount>[2]
): AgentSessionAccountHome | CodexPreparedLaunchAccount | null {
  if (
    !home ||
    provider !== 'codex' ||
    location.wslDistro !== null ||
    !isLegacyAgentSessionAccountHome(home)
  ) {
    return home
  }
  return classifyPreparedCodexLaunchAccount(home, hostIdBefore, settings)
}
