import type { CallerEstimate, HostId } from './job-scheduler-types'

export type ExecMetrics = { peakMemoryBytes: number; peakCpu: number; meanCpu: number }

export type HostPref = 'auto' | HostId
export type QueueJobStatus = 'waiting' | 'running' | 'done' | 'failed' | 'cancelled'

export type QueueJob = {
  id: string
  /** Ordem de chegada; vira o "pid" da linha no Resource Manager. */
  seq: number
  manualRank: number | null
  command: string
  cwd: string
  priority: number
  hostPref: HostPref
  status: QueueJobStatus
  host: HostId | null
  /** Quantas vezes o Mac caiu com o job rodando. */
  hostLostCount: number
  queuedAtMs: number
  startedAtMs: number | null
  finishedAtMs: number | null
  exitCode: number | null
  outputTail: string
  metrics: ExecMetrics | null
  /** Vaga: o comando roda no processo do dono, não no Orca. */
  lease?: {
    ownerPid: number
    group?: string
    immediate?: boolean
    maxJobs?: number
    maxJobsFile?: string
    macCapable?: boolean
    estimate?: CallerEstimate
    /** Pedido de novo: o lugar de quando o job entrou (nunca no futuro). */
    queuedAtMs?: number
  }
  /** Entrou pela faixa curta. */
  short?: boolean
}

// Linhas da fila nativa entram na lista do vps-heavy com um pid acima de qualquer pid real.
const NATIVE_PID_BASE = 2 ** 31

export const nativeQueuePid = (seq: number): number => NATIVE_PID_BASE + seq
export const isNativeQueuePid = (pid: number): boolean => pid > NATIVE_PID_BASE
