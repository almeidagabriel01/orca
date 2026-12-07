import { defineMethod } from '../../core'
import {
  QueueJobParams,
  QueueListParams,
  QueueMoveParams,
  QueueSubmitParams,
  QueueWaitParams
} from '../../../../../shared/rpc-contract/queue-params'
import { getQueueService } from '../../../../job-scheduler/queue-instance'

function requireJob(jobId: string) {
  const job = getQueueService().get(jobId)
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
    handler: async (params) => ({ job: getQueueService().submit(params) })
  }),
  defineMethod({
    name: 'queue.list',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueListParams,
    handler: async () => ({ jobs: getQueueService().list() })
  }),
  defineMethod({
    name: 'queue.get',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueJobParams,
    handler: async ({ jobId }) => ({ job: requireJob(jobId) })
  }),
  defineMethod({
    name: 'queue.wait',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueWaitParams,
    handler: async ({ jobId, timeoutMs }) => {
      requireJob(jobId)
      const done = getQueueService().wait(jobId)
      await (timeoutMs === undefined
        ? done
        : Promise.race([done, new Promise((resolve) => setTimeout(resolve, timeoutMs))]))
      return { job: requireJob(jobId) }
    }
  }),
  defineMethod({
    name: 'queue.cancel',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueJobParams,
    handler: async ({ jobId }) => ({ ok: getQueueService().cancel(jobId) })
  }),
  defineMethod({
    name: 'queue.move',
    permission: 'workspace',
    share: 'not-shared',
    params: QueueMoveParams,
    handler: async ({ jobId, to }) => ({ ok: getQueueService().move(jobId, to) })
  })
]
