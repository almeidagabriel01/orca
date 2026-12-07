import type { HostId } from './job-scheduler-types'

export type ExecMetrics = { peakMemoryBytes: number; peakCpu: number; meanCpu: number }

export type HostPref = 'auto' | HostId
export type QueueJobStatus = 'waiting' | 'running' | 'done' | 'failed' | 'cancelled'

export type QueueJob = {
  id: string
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
}

export type PinnedSignature = {
  signature: string
  label: string
  reason: string
  since: number
  expiresAt: number | null
}
