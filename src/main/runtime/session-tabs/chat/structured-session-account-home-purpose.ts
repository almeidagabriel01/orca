import type { StructuredAgentSessionRuntimeDeps } from '../../agent-session/installation/structured-agent-session-runtime-contract'
import type { StructuredAgentRuntimeMetadata } from '../../agent-session/installation/structured-agent-runtime-registration-types'
import {
  isLegacyAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { normalizeCodexRuntimeSelection } from '../../../codex-accounts/account-management/runtime-selection'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import {
  classifyPreparedCodexLaunchAccount,
  type CodexPreparedLaunchAccount
} from '../../../codex/structured/launch/codex-structured-launch-resolution'

export type StructuredAgentLaunchAccountDeps = Required<
  Pick<
    StructuredAgentSessionRuntimeDeps,
    'launchAccountHome' | 'prepareLaunchAccountHome' | 'launchAccountChoice'
  >
>

/** Decides which resolver purpose reads a chat's launch account home, or null when the agent keeps
 *  the account its chat was created on. `switch` always resolves the fresh segment's initial home. */
export function launchAccountHomeReadPurpose(
  metadata: Pick<
    StructuredAgentRuntimeMetadata,
    'followsSelectionBeforeFirstTurn' | 'launchFollowsSelection'
  > | null,
  providerHandleCount: number,
  purpose: 'read' | 'identity' | 'switch'
): 'read' | 'identity' | 'catalog' | null {
  const beforeFirstTurn =
    metadata?.followsSelectionBeforeFirstTurn === true && providerHandleCount === 0
  if (purpose !== 'switch' && !metadata?.launchFollowsSelection?.() && !beforeFirstTurn) {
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

/** The host's selected managed Codex account and its home; null on System default. */
export function selectedHostCodexHome(
  settings: Parameters<typeof normalizeCodexRuntimeSelection>[0] &
    Pick<Partial<GlobalSettings>, 'codexManagedAccounts'>
): { key: string; homePath: string } | null {
  const hostAccountId = normalizeCodexRuntimeSelection(settings).host
  if (hostAccountId === null) {
    return null
  }
  const homePath =
    settings.codexManagedAccounts
      ?.find((account) => account.id === hostAccountId)
      ?.managedHomePath?.trim() ?? ''
  return { key: `${hostAccountId}\0${homePath}`, homePath }
}
