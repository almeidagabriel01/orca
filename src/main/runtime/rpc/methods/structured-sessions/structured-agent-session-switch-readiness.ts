import { homedir } from 'node:os'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import type { AgentSessionMutationResult } from '../../../../../shared/agent-session/agent-session-wire'
import type { AgentSessionAgentSwitchResult } from '../../../../../shared/agent-session/conversation-context/agent-session-agent-switch'
import { refuse } from '../../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { formatAgentTypeLabel } from '../../../../../shared/agent-status/presentation/agent-type-label'
import { agyCredentialPresence } from '../../../../antigravity/login/agy-credential-presence'
import { antigravityChatRunsOnAgyHome } from '../../../../antigravity/chat/antigravity-chat-route'
import type { AgentSessionRecord } from '../../../../../shared/agent-session/lifecycle/agent-session-record'
import type { AgentSwitchParams } from '../../../../native-chat/agent-session-wire/operations/structured-agent-session-agent-switch'
import { isAgentSessionPreSpawnError } from '../../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import {
  observeStructuredAgentLaunch,
  resolveHostStructuredAgentLaunchEnvironment,
  type LaunchEnvironmentSettings
} from '../../../agent-session/launch/structured-agent-launch-support'

type SwitchReadinessRuntime = {
  requireStore(): { getSettings(): LaunchEnvironmentSettings }
  parts: {
    commands: {
      resolveRuntimeFileTarget(worktree: string): Promise<{ worktree: { path: string } }>
    }
  }
}

type SwitchReadinessHost = {
  deps: {
    store: {
      getRecord(sessionId: string): Pick<AgentSessionRecord, 'provider' | 'location'> | null
    }
  }
}

/** Refuse a cross-agent switch up front when the target CLI is missing, too old, or unsigned-in on
 *  this host, so the user gets the real reason instead of switching into a broken chat. */
export async function checkSwitchAgentReadiness(
  runtime: SwitchReadinessRuntime,
  host: SwitchReadinessHost,
  params: Pick<AgentSwitchParams, 'envelope' | 'target'>
): Promise<AgentSessionMutationResult<AgentSessionAgentSwitchResult> | null> {
  const record = host.deps.store.getRecord(params.envelope.sessionId)
  const targetAgent = params.target.agent
  if (!record || record.provider === targetAgent) {
    return null
  }
  const cwd = async () =>
    runtime.parts.commands
      .resolveRuntimeFileTarget(record.location.workspaceId)
      .then((target) => target.worktree.path, homedir)
  try {
    const release = await observeStructuredAgentLaunch(targetAgent, cwd, runtime, true)
    if (release?.status === 'missing') {
      return {
        ok: false,
        refusal: refuse(
          'agent_session_operation_invalid',
          { reason: 'cliMissing' },
          `${formatAgentTypeLabel(targetAgent)} is not installed on this host.`
        )
      }
    }
    if (release?.status === 'tooOld' && isTuiAgent(targetAgent)) {
      return {
        ok: false,
        refusal: refuse(
          'agent_session_operation_invalid',
          {
            reason: 'providerStartFailed',
            agentInstallation: {
              agent: targetAgent,
              installedVersion: release.version,
              minimumVersion: release.minimumVersion
            }
          },
          `${formatAgentTypeLabel(targetAgent)} ${release.version} is older than chats need (${release.minimumVersion}).`
        )
      }
    }
  } catch (error) {
    if (isAgentSessionPreSpawnError(error)) {
      return {
        ok: false,
        refusal: refuse(
          'agent_session_operation_invalid',
          { reason: error.reason ?? 'optionRejected' },
          error.message
        )
      }
    }
    throw error
  }
  const settings = runtime.requireStore().getSettings()
  if (targetAgent === 'antigravity' && antigravityChatRunsOnAgyHome(settings.antigravityChatAuth)) {
    const env = await resolveHostStructuredAgentLaunchEnvironment('antigravity', settings)
    const homePath = env.HOME ?? env.USERPROFILE ?? homedir()
    const presence = await agyCredentialPresence(homePath)
    if (presence === 'absent') {
      return {
        ok: false,
        refusal: refuse(
          'agent_session_operation_invalid',
          { reason: 'notSignedIn', account: 'system' },
          'Antigravity is not signed in on this host.'
        )
      }
    }
    if (presence === 'locked') {
      return {
        ok: false,
        refusal: refuse(
          'agent_session_operation_invalid',
          { reason: 'optionRejected' },
          "The host keyring is locked, so Orca can't verify Antigravity's sign-in. Unlock the keyring and try again."
        )
      }
    }
  }
  return null
}
