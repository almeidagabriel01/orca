import os from 'node:os'
import { readHeavyCommandQueue } from '../memory/host-heavy-command-queue'
import { resolveSchedulerSettings } from '../../shared/job-scheduler/job-scheduler-settings'
import {
  DEFAULT_SCHEDULER_SETTINGS,
  type SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import type { PinnedSignature } from '../../shared/job-scheduler/queue-job-types'
import { resolveExecutionSettings } from './execution-settings'
import { isEnvironmentFailure } from './failure-classifier'
import { createJobHistoryStore } from './job-history-store'
import { computeSignature } from './job-signature'
import { createLocalExecutor } from './local-executor'
import { createRemoteExecutor } from './remote-executor'
import { createQueueService, type HistoryStore, type QueueService } from './queue-service'
import { heavyQueueToJobRecords } from './vps-heavy-adapter'

export type QueueRuntimeStore = {
  getSettings?: () => { jobScheduler?: Partial<SchedulerSettings> }
  updateSettings?: (patch: Record<string, unknown>) => unknown
  getProfileStorageDirectory?: () => string
}

let instance: QueueService | null = null
let boundStore: QueueRuntimeStore | null = null
let offloadFallback: boolean | null = null

function createPersistedHistoryAdapter(
  storageDir: string,
  getSettings: () => SchedulerSettings
): HistoryStore {
  const base = createJobHistoryStore({ storageDir, getSettings })
  const pinned = new Map<string, PinnedSignature>()
  return {
    load: () => base.load(),
    get: () => base.get(),
    async record(run) {
      await base.record(run)
      if (
        run.host === 'mac' &&
        !run.ok &&
        run.failureCause &&
        isEnvironmentFailure(run.failureCause)
      ) {
        const sig = computeSignature(run.command, run.cwd)
        pinned.set(sig.key, {
          signature: sig.key,
          label: sig.normalizedCommand,
          reason: run.failureCause,
          since: Date.now(),
          expiresAt: null
        })
      }
    },
    listPinned: () => [...pinned.values()],
    releasePinned: (signature) => pinned.delete(signature),
    flush: () => base.flush()
  }
}

/** Uma fila por processo do Orca; lê GlobalSettings.jobScheduler e persiste histórico em userData. */
export function getQueueService(store?: QueueRuntimeStore): QueueService {
  if (store) {
    boundStore = store
  }
  instance ??= (() => {
    const execution = resolveExecutionSettings()
    const getSettings = (): SchedulerSettings => {
      const resolved = resolveSchedulerSettings(boundStore?.getSettings?.()?.jobScheduler)
      return offloadFallback === null ? resolved : { ...resolved, offloadEnabled: offloadFallback }
    }
    const storageDir = boundStore?.getProfileStorageDirectory?.() ?? os.tmpdir()
    const history = createPersistedHistoryAdapter(storageDir, getSettings)
    return createQueueService({
      execution,
      scheduler: getSettings,
      history,
      executors: { vps: createLocalExecutor(execution), mac: createRemoteExecutor(execution) },
      externalJobs: async () =>
        heavyQueueToJobRecords(
          await readHeavyCommandQueue({
            home: os.homedir(),
            pathEnv: process.env.PATH,
            platform: process.platform
          })
        )
    })
  })()
  return instance
}

export function getQueueOffloadEnabled(store?: QueueRuntimeStore): boolean {
  if (store) {
    boundStore = store
  }
  const fromStore = boundStore?.getSettings?.()?.jobScheduler?.offloadEnabled
  if (typeof fromStore === 'boolean') {
    return fromStore
  }
  return offloadFallback ?? DEFAULT_SCHEDULER_SETTINGS.offloadEnabled
}

export function setQueueOffloadEnabled(enabled: boolean, store?: QueueRuntimeStore): boolean {
  if (store) {
    boundStore = store
  }
  const current = boundStore?.getSettings?.()?.jobScheduler ?? {}
  if (typeof boundStore?.updateSettings === 'function') {
    boundStore.updateSettings({ jobScheduler: { ...current, offloadEnabled: enabled } })
    offloadFallback = null
  } else {
    offloadFallback = enabled
  }
  void getQueueService().pump()
  return enabled
}
