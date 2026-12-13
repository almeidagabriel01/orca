import type {
  HostCapacity,
  HostId,
  JobRecord,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import type { HostPref, QueueJob } from '../../shared/job-scheduler/queue-job-types'
import type { ExecOutcome, Executor } from './executor-types'
import type { JobHistoryStore } from './job-history-store'
import type { LeaseProcess } from './lease-run'
export type HistoryStore = Pick<
  JobHistoryStore,
  'load' | 'get' | 'record' | 'listPinned' | 'releasePinned' | 'tune' | 'feedback'
>

export type SubmitInput = {
  command: string
  cwd: string
  priority?: number
  host?: HostPref
  lease?: QueueJob['lease']
}
export type MoveTo = 'up' | 'down' | 'top' | 'bottom'

export type QueueServiceDeps = {
  executors: Record<HostId, Executor>
  /** Lido a cada decisão, para valer o que o usuário editou nas configurações. */
  scheduler: () => SchedulerSettings
  history: HistoryStore
  /** Jobs do vps-heavy fora desta fila (entram na estimativa e ocupam vagas/memória). */
  externalJobs?: () => Promise<JobRecord[]>
  hostCapacity?: (
    host: HostId,
    reachable: boolean,
    settings: SchedulerSettings
  ) => Promise<HostCapacity> | HostCapacity
  onFinished?: (job: QueueJob, outcome: ExecOutcome) => void
  now?: () => number
  leaseProcess?: LeaseProcess
  /** Fração da CPU ocupada (0..1); null = ainda sem amostra. */
  cpuBusy?: () => number | null
  /** Arquivos do vps-heavy (freio, prioridades); só em produção, os testes não tocam o home. */
  planInputs?: (
    settings: SchedulerSettings,
    nowMs: number,
    native: JobRecord[],
    external: JobRecord[],
    maxJobsFile?: string
  ) => Promise<{ records: JobRecord[]; brakeFloor: number | null; settings?: SchedulerSettings }>
}
