import type {
  AgentSessionCloudStatus,
  CloudBringBackResult,
  CloudStartCheck
} from '../../../src/shared/agent-launch/cloud/cloud-run-contract'
import { callAgentSession } from '../session/native-chat/agent-session/mobile-structured-agent-session-rpc'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'

/** The host fills these in as its reads learn to; an older one leaves them out. */
export type MobileCloudStatus = AgentSessionCloudStatus & {
  url?: string
  readAt?: number
  sessionMissing?: true
}

// Past a `git fetch` on a slow link, which both calls can run.
const CHECK_TIMEOUT_MS = 90_000

export function checkMobileCloudStart(
  client: RpcClient,
  args: { repoId: string; baseBranch?: string }
): Promise<CloudStartCheck> {
  return callAgentSession<CloudStartCheck>(
    client,
    'agentSession.cloudStartCheck',
    {
      repo: `id:${args.repoId}`,
      ...(args.baseBranch ? { baseBranch: args.baseBranch } : {})
    },
    CHECK_TIMEOUT_MS
  )
}

export function setMobileCloudCopyConsent(
  client: RpcClient,
  args: { repoId: string; accountKey: string; value: 'allowed' | 'denied' }
): Promise<unknown> {
  return callAgentSession(client, 'agentSession.setCloudCopyConsent', {
    repo: `id:${args.repoId}`,
    accountKey: args.accountKey,
    value: args.value
  })
}

/** Shows the result; with `apply`, the one shown is applied. */
export function bringMobileCloudResult(
  client: RpcClient,
  sessionId: string,
  apply?: string
): Promise<CloudBringBackResult> {
  return callAgentSession<CloudBringBackResult>(
    client,
    'agentSession.bringBack',
    { sessionId, ...(apply ? { apply } : {}) },
    CHECK_TIMEOUT_MS
  )
}
