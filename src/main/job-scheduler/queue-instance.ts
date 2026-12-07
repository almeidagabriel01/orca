import os from 'node:os'
import { readHeavyCommandQueue } from '../memory/host-heavy-command-queue'
import { DEFAULT_SCHEDULER_SETTINGS } from '../../shared/job-scheduler/job-scheduler-types'
import { resolveExecutionSettings } from './execution-settings'
import { createLocalExecutor } from './local-executor'
import { createRemoteExecutor } from './remote-executor'
import { createQueueService, type QueueService } from './queue-service'
import { countRunning, heavyQueueToJobRecords } from './vps-heavy-adapter'

let instance: QueueService | null = null

/** Uma fila por processo do Orca. Configurações: hoje os padrões; o armazenamento das configurações entra aqui. */
export function getQueueService(): QueueService {
  // Usa padrões até o store de configurações da fila (worker A/C) ser plugado.
  instance ??= (() => {
    const execution = resolveExecutionSettings()
    return createQueueService({
      execution,
      scheduler: () => DEFAULT_SCHEDULER_SETTINGS,
      executors: { vps: createLocalExecutor(execution), mac: createRemoteExecutor(execution) },
      externalRunning: async () =>
        countRunning(
          heavyQueueToJobRecords(
            await readHeavyCommandQueue({
              home: os.homedir(),
              pathEnv: process.env.PATH,
              platform: process.platform
            })
          )
        )
    })
  })()
  return instance
}
