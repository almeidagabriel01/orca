import { defineLayoutWriteMethod } from '../../../layout-write-method'
import { callerListIn } from '../../../../session-tabs/person/person-workspace-target'
import {
  requireInstalledStructuredHost as requireInstalledHost,
  requireStructuredCapability
} from '../creation/structured-agent-session-gate'
import { getStructuredAgentSessionHost } from '../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import { SleepWorkspaceParams } from '#shared/rpc-contract/structured-agent-session/structured-agent-session-params'

export const STRUCTURED_AGENT_SESSION_SLEEP_WORKSPACE_METHODS = [
  defineLayoutWriteMethod({
    name: 'agentSession.sleepWorkspace',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: { class: 'scoped', hostWindow: 'none' } },
    params: SleepWorkspaceParams,
    handler: async (params, ctx) => {
      requireStructuredCapability(ctx)
      // A teammate sleeps their own list's chats in their agent's Home; the owner sleeps them all.
      const list = callerListIn(
        ctx.runtime.parts.bots.records.list(),
        params.workspaceId,
        ctx.callerScope
      )
      const member =
        list === 'host'
          ? undefined
          : (sessionId: string) => ctx.runtime.parts.chats.chatTabPerson(sessionId) === list
      if (params.markAsleep) {
        return (await requireInstalledHost(ctx)).sleepWorkspace(
          params.workspaceId,
          true,
          undefined,
          member
        )
      }
      const installed = getStructuredAgentSessionHost()
      if (installed) {
        return installed.sleepWorkspace(params.workspaceId, params.markAsleep, undefined, member)
      }
      let store: Awaited<ReturnType<typeof ctx.runtime.parts.host.openAgentSessionRecordStore>>
      try {
        store = await ctx.runtime.parts.host.openAgentSessionRecordStore()
      } catch (error) {
        const appeared = getStructuredAgentSessionHost()
        if (appeared) {
          return appeared.sleepWorkspace(params.workspaceId, params.markAsleep, undefined, member)
        }
        console.warn('[agent-session] workspace sleep record inventory unavailable', error)
        return { stoppedSessionIds: [], failures: [{ reason: 'inventory-unavailable' }] }
      }
      const appeared = getStructuredAgentSessionHost()
      if (appeared) {
        return appeared.sleepWorkspace(params.workspaceId, params.markAsleep, undefined, member)
      }
      try {
        const records = store
          .listConversations()
          .filter(
            (record) =>
              record.location.workspaceId === params.workspaceId &&
              record.location.executionHostId === LOCAL_EXECUTION_HOST_ID &&
              (member?.(record.sessionId) ?? true)
          )
        const stoppedSessionIds = records
          .filter((record) => record.neverStarted)
          .map((record) => record.sessionId)
        const failures = records
          .filter((record) => !record.neverStarted)
          .map((record) => ({ sessionId: record.sessionId, reason: 'stop-unverifiable' as const }))
        return failures.length > 0 ? { stoppedSessionIds, failures } : { stoppedSessionIds }
      } catch (error) {
        console.warn('[agent-session] workspace sleep record inventory failed', error)
        return { stoppedSessionIds: [], failures: [{ reason: 'inventory-unavailable' }] }
      }
    }
  })
]
