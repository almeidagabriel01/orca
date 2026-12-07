import type { HostId } from '../../shared/job-scheduler/job-scheduler-types'

export type ExecRequest = { jobId: string; command: string; cwd: string }

import type { ExecMetrics } from '../../shared/job-scheduler/queue-job-types'

export type { ExecMetrics }

/**
 * exited: o comando terminou (qualquer código; não se refaz).
 * host-lost: o host sumiu no meio (ssh caiu, sonda falhou); o job volta à fila.
 * cancelled: cancelado pelo usuário.
 */
export type ExecOutcome = ExecMetrics & { durationMs: number; outputTail: string } & (
    | { kind: 'exited'; exitCode: number | null; signal: string | null }
    | { kind: 'host-lost'; reason: string }
    | { kind: 'cancelled' }
  )

export type Executor = {
  host: HostId
  /** Alcançável agora (a VPS sempre; o Mac por sonda com tempo limite). */
  isReachable(): Promise<boolean>
  run(request: ExecRequest, signal: AbortSignal): Promise<ExecOutcome>
}
