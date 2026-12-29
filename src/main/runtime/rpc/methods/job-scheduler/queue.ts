import { defineMethod } from '../../core'
import {
  QueueDeleteRuleParams,
  QueueGetOffloadParams,
  QueueGetParamsParams,
  QueueJobParams,
  QueueLeaseParams,
  QueueListParams,
  QueueListRulesParams,
  QueueListPinnedParams,
  QueueMoveParams,
  QueuePlanParams,
  QueueReleaseParams,
  QueueReleasePinnedParams,
  QueueSetOffloadParams,
  QueueSetParamsParams,
  QueueSubmitParams,
  QueueWaitParams
} from '#shared/rpc-contract/queue-params'
import {
  getQueueOffloadEnabled,
  getQueueService,
  setQueueOffloadEnabled,
  type QueueRuntimeStore
} from '../../../../job-scheduler/queue-instance'
import {
  patchNative,
  readParams,
  vpsHeavyConfigDir
} from '../../../../job-scheduler/vps-heavy-config'
import {
  deleteLearnedRule,
  readLearnedRules
} from '../../../../job-scheduler/vps-heavy-learned-rules'

type Ctx = { runtime: { parts: { host: { requireStore: () => unknown } } } }

const storeFrom = (ctx: Ctx): QueueRuntimeStore =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the runtime store is the persistence Store, which implements these members.
  ctx.runtime.parts.host.requireStore() as QueueRuntimeStore
const serviceFrom = (ctx: Ctx) => getQueueService(storeFrom(ctx))

function requireJob(service: ReturnType<typeof getQueueService>, jobId: string) {
  const job = service.get(jobId)
  if (!job) {
    throw new Error('queue_job_not_found')
  }
  return job
}

// A Mac is the offload target, so it never probes itself.
async function offloadState(store: QueueRuntimeStore, enabled: boolean) {
  const supported = process.platform !== 'darwin'
  const macReachable = supported && (await getQueueService(store).isMacReachable())
  return { enabled, macReachable, supported }
}

export const QUEUE_METHODS = [
  defineMethod({
    name: 'queue.submit',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueSubmitParams,
    handler: async (params, ctx) => ({ job: serviceFrom(ctx).submit(params) })
  }),
  defineMethod({
    name: 'queue.lease',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueLeaseParams,
    handler: async (params, ctx) => ({ job: serviceFrom(ctx).submit(params) })
  }),
  defineMethod({
    name: 'queue.list',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueListParams,
    handler: async (_params, ctx) => {
      const service = serviceFrom(ctx)
      const plan = await service.plan()
      return { jobs: service.list(), plan, autoMax: service.autoMax() }
    }
  }),
  defineMethod({
    name: 'queue.plan',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueuePlanParams,
    handler: async (_params, ctx) => ({ plan: await serviceFrom(ctx).plan() })
  }),
  defineMethod({
    name: 'queue.getOffload',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueGetOffloadParams,
    handler: async (_params, ctx) => {
      const store = storeFrom(ctx)
      return offloadState(store, getQueueOffloadEnabled(store))
    }
  }),
  defineMethod({
    name: 'queue.setOffload',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueSetOffloadParams,
    handler: async ({ enabled }, ctx) => {
      const store = storeFrom(ctx)
      return offloadState(store, setQueueOffloadEnabled(enabled, store))
    }
  }),
  // Parâmetros do vps-heavy deste host: leem e gravam o native.json daqui (VPS ou Mac).
  defineMethod({
    name: 'queue.getParams',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueGetParamsParams,
    handler: async () => ({ values: await readParams(vpsHeavyConfigDir()) })
  }),
  defineMethod({
    name: 'queue.setParams',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueSetParamsParams,
    handler: async ({ patch }) => {
      const dir = vpsHeavyConfigDir()
      await patchNative(dir, patch)
      return { values: await readParams(dir) }
    }
  }),
  defineMethod({
    name: 'queue.listRules',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueListRulesParams,
    handler: async () => ({ rules: await readLearnedRules(vpsHeavyConfigDir()) })
  }),
  defineMethod({
    name: 'queue.deleteRule',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueDeleteRuleParams,
    handler: async ({ id }) => ({ rules: await deleteLearnedRule(vpsHeavyConfigDir(), id) })
  }),
  defineMethod({
    name: 'queue.listPinned',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueListPinnedParams,
    handler: async (_params, ctx) => ({ pinned: await serviceFrom(ctx).listPinned() })
  }),
  defineMethod({
    name: 'queue.releasePinned',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueReleasePinnedParams,
    handler: async ({ signature }, ctx) => ({
      ok: await serviceFrom(ctx).releasePinned(signature)
    })
  }),
  defineMethod({
    name: 'queue.get',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueJobParams,
    handler: async ({ jobId }, ctx) => ({ job: requireJob(serviceFrom(ctx), jobId) })
  }),
  defineMethod({
    name: 'queue.wait',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueWaitParams,
    handler: async ({ jobId, timeoutMs }, ctx) => {
      const service = serviceFrom(ctx)
      requireJob(service, jobId)
      const done = service.wait(jobId)
      await (timeoutMs === undefined
        ? done
        : Promise.race([done, new Promise((resolve) => setTimeout(resolve, timeoutMs))]))
      return { job: requireJob(service, jobId) }
    }
  }),
  defineMethod({
    name: 'queue.cancel',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueJobParams,
    handler: async ({ jobId }, ctx) => ({ ok: serviceFrom(ctx).cancel(jobId) })
  }),
  defineMethod({
    name: 'queue.release',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueReleaseParams,
    handler: async ({ jobId, exitCode, ...usage }, ctx) => ({
      ok: serviceFrom(ctx).release(jobId, exitCode === undefined ? null : { exitCode, ...usage })
    })
  }),
  defineMethod({
    name: 'queue.move',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: QueueMoveParams,
    handler: async ({ jobId, to }, ctx) => ({ ok: serviceFrom(ctx).move(jobId, to) })
  })
]
