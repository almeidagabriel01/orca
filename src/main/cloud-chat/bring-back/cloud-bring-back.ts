import type { z } from 'zod'
import type { CloudBringBackResult } from '#shared/agent-launch/cloud/cloud-run-contract'
import { isLegacyAgentSessionAccountHome } from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { BringBackParams } from '#shared/rpc-contract/structured-agent-session/cloud-run-params'
import {
  claudeProbeEnvAsync,
  resolveClaudeChildEnvSources
} from '../../claude/structured/launch/claude-structured-child-env'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { resolveAgentSessionLaunchDirectory } from '../../runtime/agent-session/launch/agent-session-launch-directory'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { cloudChatThreadsDirectory } from '../bridge/cloud-chat-thread'
import { CloudChatThreadStore } from '../bridge/cloud-chat-thread-store'
import { claudeCloudEventsReader } from '../claude/claude-cloud-reply'
import { isClaudeCloudSessionId } from '../claude/claude-cloud-session-id'
import { claudeCloudEnv } from '../launch/claude-cloud-config-dir'
import { cloudRunAccountProblem } from '../start-check/cloud-run-account-problem'
import { bringBackCloudResult } from './cloud-result'
import { refused } from './cloud-result-report'

/** `agentSession.bringBack`: reads the chat's cloud session with the account it started on. */
export async function bringCloudResultBack(
  _runtime: OrcaRuntimeService,
  { sessionId, apply }: z.infer<typeof BringBackParams>
): Promise<CloudBringBackResult> {
  const host = getStructuredAgentSessionHost()
  const record = host?.deps.store.getRecord(sessionId)
  const cloudRun = record?.cloudRun
  if (!host || !record || !cloudRun || record.provider !== 'claude-cloud') {
    return refused('not_a_cloud_chat')
  }
  const home = record.accountHome
  if (!isLegacyAgentSessionAccountHome(home) || home.variable !== 'CLAUDE_CONFIG_DIR') {
    return refused('account_changed')
  }
  const threads = cloudChatThreadsDirectory(host.deps.journalDatabase.stateDirectory)
  const nativeId = record.providerHandleChain.at(-1)?.handle.nativeId
  const thread = nativeId ? new CloudChatThreadStore(threads).read(nativeId) : null
  const threadId = thread?.threadId
  if (!threadId || !isClaudeCloudSessionId(threadId)) {
    return refused('no_changes')
  }
  const { store, resolveWorkspacePath } = host.deps
  if (!resolveWorkspacePath) {
    return refused('does_not_apply')
  }
  const { command, prefixArgs, ...sources } = await resolveClaudeChildEnvSources({})
  const env = claudeCloudEnv(
    home.path,
    await claudeProbeEnvAsync({ command, prefixArgs, ...sources })
  )
  return bringBackCloudResult({
    // A later session of the chat may have started from other code than its first.
    run: thread.run ?? cloudRun,
    sessionId: threadId,
    workspace: await resolveAgentSessionLaunchDirectory({ store, resolveWorkspacePath }, record),
    read: claudeCloudEventsReader(
      // Away from the workspace, whose settings the read must not load.
      { command, prefixArgs, env, cwd: threads },
      new AbortController().signal
    ),
    accountProblem: () => cloudRunAccountProblem(env.CLAUDE_CONFIG_DIR, cloudRun.accountKey),
    ...(apply === undefined ? {} : { apply })
  })
}
