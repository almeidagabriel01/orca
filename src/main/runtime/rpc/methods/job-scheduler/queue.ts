import { defineMethod } from '../../core'
import {
  QueueGetOffloadParams,
  QueueJobParams,
  QueueLeaseParams,
  QueueListParams,
  QueueListPinnedParams,
  QueueMoveParams,
  QueuePlanParams,
  QueueReleaseParams,
  QueueReleasePinnedParams,
  QueueSetOffloadParams,
  QueueSubmitParams,
  QueueWaitParams
} from '../../../../../shared/rpc-contract/queue-params'
import {
  getQueueOffloadEnabled,
  getQueueService,
  setQueueOffloadEnabled,
  type QueueRuntimeStore
} from '../../../../job-scheduler/queue-instance'

type Ctx = { runtime: { requireStore: () => unknown } }

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the runtime store is the persistence Store, which implements these members.
const storeFrom = (ctx: Ctx): QueueRuntimeStore => ctx.runtime.requireStore() as QueueRuntimeStore
const serviceFrom = (ctx: Ctx) => getQueueService(storeFrom(ctx))

function requireJob(service: ReturnType<typeof getQueueService>, jobId: string) {
  const job = service.get(jobId)
  if (!job) {
    throw new Error('queue_job_not_found')
  }
  return job
}

export const QUEUE_METHODS = [
  defineMethod({
    name: 'queue.submit',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueSubmitParams,
    handler: async (params, ctx) => ({ job: serviceFrom(ctx).submit(params) })
  }),
  defineMethod({
    name: 'queue.lease',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueLeaseParams,
    handler: async (params, ctx) => ({ job: serviceFrom(ctx).submit(params) })
  }),
  defineMethod({
    name: 'queue.list',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueListParams,
    handler: async (_params, ctx) => {
      const service = serviceFrom(ctx)
      return { jobs: service.list(), plan: await service.plan() }
    }
  }),
  defineMethod({
    name: 'queue.plan',
    permission: 'workspace',
    share: 'not-shared',
    params: QueuePlanParams,
    handler: async (_params, ctx) => ({ plan: await serviceFrom(ctx).plan() })
  }),
  defineMethod({
    name: 'queue.getOffload',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueGetOffloadParams,
    handler: async (_params, ctx) => {
      const store = storeFrom(ctx)
      const service = getQueueService(store)
      return {
        enabled: getQueueOffloadEnabled(store),
        macReachable: await service.isMacReachable()
      }
    }
  }),
  defineMethod({
    name: 'queue.setOffload',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueSetOffloadParams,
    handler: async ({ enabled }, ctx) => {
      const store = storeFrom(ctx)
      const service = getQueueService(store)
      return {
        enabled: setQueueOffloadEnabled(enabled, store),
        macReachable: await service.isMacReachable()
      }
    }
  }),
  defineMethod({
    name: 'queue.listPinned',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueListPinnedParams,
    handler: async (_params, ctx) => ({ pinned: await serviceFrom(ctx).listPinned() })
  }),
  defineMethod({
    name: 'queue.releasePinned',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueReleasePinnedParams,
    handler: async ({ signature }, ctx) => ({
      ok: await serviceFrom(ctx).releasePinned(signature)
    })
  }),
  defineMethod({
    name: 'queue.get',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueJobParams,
    handler: async ({ jobId }, ctx) => ({ job: requireJob(serviceFrom(ctx), jobId) })
  }),
  defineMethod({
    name: 'queue.wait',
    permission: 'workspace',
    share: 'not-shared',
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
    params: QueueJobParams,
    handler: async ({ jobId }, ctx) => ({ ok: serviceFrom(ctx).cancel(jobId) })
  }),
  defineMethod({
    name: 'queue.release',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueReleaseParams,
    handler: async ({ jobId, exitCode, ...usage }, ctx) => ({
      ok: serviceFrom(ctx).release(jobId, exitCode === undefined ? null : { exitCode, ...usage })
    })
  }),
  defineMethod({
    name: 'queue.move',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueMoveParams,
    handler: async ({ jobId, to }, ctx) => ({ ok: serviceFrom(ctx).move(jobId, to) })
  })
]
