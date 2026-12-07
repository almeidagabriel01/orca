import { resolveSchedulerSettings } from '../../shared/job-scheduler/job-scheduler-settings'
import type {
  Estimate,
  HostCapacity,
  JobRecord,
  Plan,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import { estimateJob } from './job-estimator'
import { createJobHistoryStore, type JobHistoryStore } from './job-history-store'
import { planJobs } from './job-planner'
import { computeSignature } from './job-signature'

export type JobSchedulerHost = {
  getSettings: () => { jobScheduler?: unknown }
  getProfileStorageDirectory: () => string
}

/** O que o chamador sabe de um job; a assinatura é calculada aqui. */
export type PlanJobInput = Omit<JobRecord, 'signature'>

export type JobScheduler = {
  settings: () => SchedulerSettings
  history: JobHistoryStore
  plan: (
    jobs: PlanJobInput[],
    capacities: HostCapacity[]
  ) => Promise<{ plan: Plan; estimates: Record<string, Estimate> }>
}

export function createJobScheduler(host: JobSchedulerHost, now = Date.now): JobScheduler {
  const settings = (): SchedulerSettings =>
    resolveSchedulerSettings(host.getSettings().jobScheduler)
  const history = createJobHistoryStore({
    storageDir: () => host.getProfileStorageDirectory(),
    getSettings: settings,
    now
  })
  return {
    settings,
    history,
    async plan(jobs, capacities) {
      const learned = await history.load()
      const s = settings()
      const records = jobs.map((j) => ({ ...j, signature: computeSignature(j.command, j.cwd) }))
      return {
        plan: planJobs(records, capacities, learned, s, now(), history.tune(capacities, records)),
        estimates: Object.fromEntries(records.map((j) => [j.jobId, estimateJob(j, learned, s)]))
      }
    }
  }
}

let instance: JobScheduler | null = null

/** Um por processo: a fila e o RPC leem e gravam o mesmo histórico. */
export function getJobScheduler(host: JobSchedulerHost): JobScheduler {
  instance ??= createJobScheduler(host)
  void instance.history.load()
  return instance
}
