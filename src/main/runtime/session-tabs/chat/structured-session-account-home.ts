import type { StructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { structuredAgentRuntimeMetadata } from '../../agent-session/installation/structured-agent-runtime-metadata'
import { getProfileUserDataPath } from '../../../orca-profiles/profile-storage-paths'
import { resolveHostStructuredAgentLaunchEnvironment } from '../../agent-session/launch/structured-agent-launch-support'
import { structuredAgentConfiguredArgs } from '../../../native-chat/agent-launch/structured-agent-configured-args'
import { agentWorkspaceTrustDecisionForWorkspace } from '../../../agent-launch/trust/agent-workspace-trust-spawn'
import { OrcaRuntimeWithStructuredSessionCliWriterHost } from './structured-session-cli-writer-host'
import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { chatLaunchAccountChoice } from '../../../claude-accounts/selection/claude-chat-account-choice'
import type { StructuredAgentSessionRuntimeDeps } from '../../agent-session/installation/structured-agent-session-runtime-contract'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { normalizeCodexRuntimeSelection } from '../../../codex-accounts/account-management/runtime-selection'
import { agentSessionRefusalError } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'

import type { StructuredAgentRuntimeMetadata } from '../../agent-session/installation/structured-agent-runtime-registration-types'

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

export abstract class OrcaRuntimeWithStructuredSessionAccountHome extends OrcaRuntimeWithStructuredSessionCliWriterHost {
  /** Resolve account home through this host's agent registration; null means unregistered and create refuses. */
  protected structuredAgentAccountHomeResolver(
    agent: StructuredAgentId,
    worktree: string,
    purpose: 'launch' | 'read' | 'identity' | 'catalog',
    hostLaunchDirectory?: string
  ) {
    const registration = structuredAgentRuntimeMetadata(agent)
    if (!registration) {
      return null
    }
    return async ({ launchEnv, location }, permissionMode?: string, accountChoice?: string) =>
      registration.resolveAccountHome(
        {
          launchEnv,
          location: location ?? null,
          purpose,
          ...(permissionMode ? { permissionMode } : {}),
          ...(accountChoice !== undefined ? { accountChoice } : {}),
          workspacePath:
            purpose === 'launch'
              ? async () =>
                  hostLaunchDirectory ??
                  (await this.resolveRuntimeFileTarget(worktree)).worktree.path
              : null
        },
        {
          getClaudeConfigDirectory: (target) => this.accounts.getClaudeConfigDirectory(target),
          prepareCodexLaunchHome: this.prepareCodexStructuredLaunchFn,
          readCodexLaunchHome: this.resolveCodexStructuredLaunchHomeFn,
          workspaceTrustSettings: () => this.requireStore().getSettings(),
          workspaceTrustRepoDecision: (launchLocation) =>
            launchLocation?.workspaceKind === 'folder'
              ? undefined
              : agentWorkspaceTrustDecisionForWorkspace(
                  launchLocation?.workspaceId,
                  this.requireStore()
                ),
          // The chat host's own state root (ensureStructuredAgentSessionHost).
          stateDirectory: getProfileUserDataPath(),
          hostLaunchEnvironment: (agent) =>
            resolveHostStructuredAgentLaunchEnvironment(agent, this.requireStore().getSettings()),
          launchArgs: (agent) =>
            structuredAgentConfiguredArgs(agent, this.requireStore().getSettings()),
          hostSettings: () => this.requireStore().getSettings()
        }
      )
  }

  /** The account home a start of this chat would launch under now, read without side effects; null
   *  for an agent whose chats keep the account they were created on. `identity` names it before its
   *  folder exists; `switch` resolves the initial home for a fresh segment on another agent. */
  async resolveStructuredAgentLaunchAccountHome(
    record: AgentSessionRecord,
    purpose: 'read' | 'identity' | 'switch' = 'read'
  ): Promise<AgentSessionAccountHome | null> {
    const { provider, location } = record
    const metadata = structuredAgentRuntimeMetadata(provider)
    const readPurpose = launchAccountHomeReadPurpose(
      metadata,
      record.providerHandleChain.length,
      purpose
    )
    if (!readPurpose) {
      return null
    }
    const read = this.structuredAgentAccountHomeResolver(provider, '', readPurpose)
    const launchEnv = this.structuredAgentLaunchEnv(provider, this.requireStore().getSettings())
    const account = chatLaunchAccountChoice(this.store ?? undefined, record)
    return (await read?.({ launchEnv, location }, undefined, account)) ?? null
  }

  /** The chat host's reads of the account a chat's next start runs on, all through one choice. */
  structuredAgentLaunchAccountDeps(): Required<
    Pick<
      StructuredAgentSessionRuntimeDeps,
      'launchAccountHome' | 'prepareLaunchAccountHome' | 'launchAccountChoice'
    >
  > {
    return {
      launchAccountHome: (record, purpose) =>
        this.resolveStructuredAgentLaunchAccountHome(record, purpose),
      prepareLaunchAccountHome: (record, launchDirectory) =>
        this.prepareStructuredAgentLaunchAccountHome(record, launchDirectory),
      launchAccountChoice: (record) => chatLaunchAccountChoice(this.store ?? undefined, record)
    }
  }

  /** This desktop selects the real System Default for Codex now: no managed account, and the
   *  installed read-only route keeps ~/.codex under the current launch overlay. Only a synchronous
   *  answer counts; any doubt is false. */
  codexSystemDefaultHomeSelected(): boolean {
    const read = this.resolveCodexStructuredLaunchHomeFn
    if (!read || process.versions.electron === undefined) {
      return false
    }
    const settings = this.requireStore().getSettings()
    if (normalizeCodexRuntimeSelection(settings).host !== null) {
      return false
    }
    try {
      const home = read({ launchEnv: this.structuredAgentLaunchEnv('codex', settings) })
      if (home instanceof Promise) {
        home.catch(() => {})
        return false
      }
      return home === null
    } catch {
      return false
    }
  }

  /** The same account, prepared for a start in `launchDirectory` as a create prepares it. */
  async prepareStructuredAgentLaunchAccountHome(
    record: AgentSessionRecord,
    launchDirectory: string
  ): Promise<AgentSessionAccountHome | null> {
    const { provider, location } = record
    if (!structuredAgentRuntimeMetadata(provider)?.launchFollowsSelection?.()) {
      return null
    }
    const prepare = this.structuredAgentAccountHomeResolver(provider, '', 'launch', launchDirectory)
    await this.accounts.prepareHostAgentLaunch(provider)
    const launchEnv = this.structuredAgentLaunchEnv(provider, this.requireStore().getSettings())
    const account = chatLaunchAccountChoice(this.store ?? undefined, record)
    return (await prepare?.({ launchEnv, location }, undefined, account)) ?? null
  }

  /** Resolve account home through this host's agent registration when reading catalogs or switching harnesses. */
  async resolveStructuredAgentAccountHome(
    agent: StructuredAgentId,
    purpose: 'read' | 'catalog' | 'launch' = 'read',
    scope?: {
      worktree?: string
      location?: AgentSessionRecord['location'] | null
      launchDirectory?: string
      /** ACP agents pick their backend by it, as chat creation does. */
      permissionMode?: string
    }
  ): Promise<AgentSessionAccountHome> {
    const resolveAccountHome = this.structuredAgentAccountHomeResolver(
      agent,
      scope?.worktree ?? '',
      purpose,
      scope?.launchDirectory
    )
    if (!resolveAccountHome) {
      throw agentSessionRefusalError('structured_agent_session_unsupported', {
        reason: 'hostUnsupported'
      })
    }
    // Read and catalog lookups still await the initial host account push (null = no agent prep).
    await this.accounts.prepareHostAgentLaunch(purpose === 'launch' ? agent : null)
    const launchEnv = this.structuredAgentLaunchEnv(agent, this.requireStore().getSettings())
    return resolveAccountHome(
      { launchEnv, location: scope?.location ?? null },
      scope?.permissionMode
    )
  }
}
