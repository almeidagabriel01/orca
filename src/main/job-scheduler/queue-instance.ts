import { sampleHeavyCommandQueue } from '../memory/host-heavy-command-queue'
import type { SchedulerSettings } from '../../shared/job-scheduler/job-scheduler-types'
import { getJobScheduler, type JobSchedulerHost } from './job-scheduler-service'
import { createLocalExecutor } from './local-executor'
import { createRemoteExecutor } from './remote-executor'
import { createQueueService, type QueueService } from './queue-service'
import { heavyQueueToJobRecords } from './vps-heavy-adapter'
import { planInputs } from './vps-heavy-config'

export type QueueRuntimeStore = JobSchedulerHost & {
  updateSettings: (patch: Record<string, unknown>) => unknown
}

let instance: QueueService | null = null

/** Uma fila por processo, sobre o mesmo planejador e histórico de `jobScheduler.*`. */
export function getQueueService(store: QueueRuntimeStore): QueueService {
  instance ??= (() => {
    const scheduler = getJobScheduler(store)
    const getSettings = (): SchedulerSettings => scheduler.settings()
    return createQueueService({
      scheduler: getSettings,
      history: scheduler.history,
      planInputs,
      executors: {
        vps: createLocalExecutor(getSettings),
        mac: createRemoteExecutor(getSettings)
      },
      externalJobs: async () => heavyQueueToJobRecords(await sampleHeavyCommandQueue())
    })
  })()
  return instance
}

/** A fila só existe depois do primeiro `queue.*`; leitores que não criam usam isto. */
export const peekQueueService = (): QueueService | null => instance

export function getQueueOffloadEnabled(store: QueueRuntimeStore): boolean {
  return getJobScheduler(store).settings().offloadEnabled
}

export function setQueueOffloadEnabled(enabled: boolean, store: QueueRuntimeStore): boolean {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: settings come from the store; read as a plain record before merging one key.
  const current = (store.getSettings().jobScheduler ?? {}) as Record<string, unknown>
  store.updateSettings({ jobScheduler: { ...current, offloadEnabled: enabled } })
  void getQueueService(store).pump()
  return enabled
}
