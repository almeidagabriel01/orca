import { defineMethod } from '../../core'
import {
  JobSchedulerFeedbackParams,
  JobSchedulerPlanParams,
  JobSchedulerRecordRunParams
} from '#shared/rpc-contract/job-scheduler-params'
import {
  getJobScheduler,
  type JobSchedulerHost
} from '../../../../job-scheduler/job-scheduler-service'

const scheduler = (ctx: { runtime: { parts: { host: { requireStore: () => unknown } } } }) =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the runtime store is the persistence Store, which implements these members.
  getJobScheduler(ctx.runtime.parts.host.requireStore() as JobSchedulerHost)

export const JOB_SCHEDULER_METHODS = [
  defineMethod({
    name: 'jobScheduler.plan',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: JobSchedulerPlanParams,
    handler: async ({ jobs, capacities }, ctx) => scheduler(ctx).plan(jobs, capacities)
  }),
  defineMethod({
    name: 'jobScheduler.recordRun',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: JobSchedulerRecordRunParams,
    handler: async (run, ctx) => {
      await scheduler(ctx).history.record(run)
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'jobScheduler.feedback',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: JobSchedulerFeedbackParams,
    handler: async ({ command, cwd, action }, ctx) => {
      await scheduler(ctx).history.feedback(command, cwd, action)
      return { ok: true }
    }
  })
]
