import type { CloudStartCheck } from '#shared/agent-launch/cloud/cloud-run-contract'
import {
  BringBackParams,
  CloudStartCheckParams,
  SetCloudCopyConsentParams
} from '#shared/rpc-contract/structured-agent-session/cloud-run-params'
import { bringCloudResultBack } from '../../../../../cloud-chat/bring-back/cloud-bring-back'
import { saveCloudCopyConsent } from '../../../../../cloud-chat/start-check/cloud-copy-consent'
import { checkCloudStart } from '../../../../../cloud-chat/start-check/cloud-start-check'
import { isPersonRpcCaller } from '../../../callers/rpc-caller-identity'
import { defineMethod } from '../../../core'
import {
  requireInstalledStructuredHost,
  requireStructuredCapability
} from '../creation/structured-agent-session-gate'

export const STRUCTURED_AGENT_SESSION_CLOUD_RUNS_METHODS = [
  defineMethod({
    name: 'agentSession.cloudStartCheck',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'execution-host', teammate: 'refused' },
    params: CloudStartCheckParams,
    handler: async (params, ctx): Promise<CloudStartCheck> => {
      requireStructuredCapability(ctx)
      const checked = await checkCloudStart(ctx.runtime, params)
      if (!checked.ok) {
        return checked
      }
      const { account, source, commit } = checked.start.run
      return { ok: true, account, source, commit }
    }
  }),
  defineMethod({
    name: 'agentSession.setCloudCopyConsent',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'execution-host', teammate: 'refused' },
    params: SetCloudCopyConsentParams,
    handler: async (params, ctx) => {
      requireStructuredCapability(ctx)
      // An agent must never be able to allow itself this.
      if (!isPersonRpcCaller(ctx) || ctx.orchestrationCaller !== undefined) {
        throw new Error('Only a person can answer this, in Orca.')
      }
      await saveCloudCopyConsent(ctx.runtime, params)
      return { ok: true as const }
    }
  }),
  defineMethod({
    name: 'agentSession.bringBack',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'execution-host', teammate: 'refused' },
    params: BringBackParams,
    handler: async (params, ctx) => {
      await requireInstalledStructuredHost(ctx, params.sessionId)
      return bringCloudResultBack(ctx.runtime, params)
    }
  })
]
