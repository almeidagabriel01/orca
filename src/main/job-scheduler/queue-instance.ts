import { mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { readHeavyCommandQueue } from '../memory/host-heavy-command-queue'
import {
  DEFAULT_SCHEDULER_SETTINGS,
  type SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import type { PinnedSignature } from '../../shared/job-scheduler/queue-job-types'
import { resolveExecutionSettings } from './execution-settings'
import { isEnvironmentFailure } from './failure-classifier'
import { loadHistory, recordRun, saveHistory, type JobHistory } from './job-history'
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

/** Leitura defensiva de GlobalSettings.jobScheduler até resolveSchedulerSettings entrar no #50. */
export function resolveJobSchedulerSettings(
  partial?: Partial<SchedulerSettings>
): SchedulerSettings {
  if (!partial) {
    return DEFAULT_SCHEDULER_SETTINGS
  }
  return {
    ...DEFAULT_SCHEDULER_SETTINGS,
    ...partial,
    offloadRules: {
      ...DEFAULT_SCHEDULER_SETTINGS.offloadRules,
      ...partial.offloadRules
    },
    slotsPerHost: {
      ...DEFAULT_SCHEDULER_SETTINGS.slotsPerHost,
      ...partial.slotsPerHost
    },
    memoryReserveBytes: {
      ...DEFAULT_SCHEDULER_SETTINGS.memoryReserveBytes,
      ...partial.memoryReserveBytes
    },
    kindDefaultDurationMs: {
      ...DEFAULT_SCHEDULER_SETTINGS.kindDefaultDurationMs,
      ...partial.kindDefaultDurationMs
    }
  }
}

function createFileHistoryStore(
  getStorageDir: () => string,
  getSettings: () => SchedulerSettings
): HistoryStore {
  let history: JobHistory = {}
  const pinned = new Map<string, PinnedSignature>()
  const filePath = (): string => path.join(getStorageDir(), getSettings().historyFile)
  return {
    async load() {
      history = await loadHistory(filePath())
      return history
    },
    get: () => history,
    async record(run) {
      const settings = getSettings()
      const sig = computeSignature(run.command, run.cwd)
      const nowMs = Date.now()
      history = recordRun(
        history,
        {
          key: sig.key,
          kind: sig.kind,
          durationMs: run.durationMs,
          peakMemoryBytes: run.peakMemoryBytes,
          cpu: run.cpu,
          nowMs
        },
        settings
      )
      if (
        run.host === 'mac' &&
        !run.ok &&
        run.failureCause &&
        isEnvironmentFailure(run.failureCause)
      ) {
        pinned.set(sig.key, {
          signature: sig.key,
          label: sig.normalizedCommand,
          reason: run.failureCause,
          since: nowMs,
          expiresAt: null
        })
      }
      await this.flush?.()
      return history
    },
    listPinned: () => [...pinned.values()],
    releasePinned: (signature) => pinned.delete(signature),
    async flush() {
      const target = filePath()
      await mkdir(path.dirname(target), { recursive: true })
      await saveHistory(target, history)
    }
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
      const resolved = resolveJobSchedulerSettings(boundStore?.getSettings?.()?.jobScheduler)
      return offloadFallback === null ? resolved : { ...resolved, offloadEnabled: offloadFallback }
    }
    const getStorageDir = (): string => boundStore?.getProfileStorageDirectory?.() ?? os.tmpdir()
    const history = createFileHistoryStore(getStorageDir, getSettings)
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
