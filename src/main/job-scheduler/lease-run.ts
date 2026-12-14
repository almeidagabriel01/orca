// Vaga concedida: quem roda o comando é o próprio chamador (o script da fila), fora do Orca.
// Reiniciar o Orca não mata o job; a vaga some quando o dono solta ou morre.
import type { JobRecord } from '../../shared/job-scheduler/job-scheduler-types'
import type { QueueJob } from '../../shared/job-scheduler/queue-job-types'
import type { ExecOutcome } from './executor-types'

export type LeaseProcess = {
  isAlive: (pid: number) => boolean
  terminate: (pid: number) => void
  pollMs: number
}

export type LeaseResult = { exitCode: number; peakMemoryBytes?: number; meanCpu?: number }

export const systemLeaseProcess: LeaseProcess = {
  isAlive: (pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch (error) {
      return error instanceof Error && 'code' in error && error.code === 'EPERM'
    }
  },
  terminate: (pid) => {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      // Já saiu.
    }
  },
  pollMs: 1000
}

export function holdLease(
  ownerPid: number,
  signal: AbortSignal,
  released: Promise<LeaseResult | null>,
  proc: LeaseProcess
): Promise<ExecOutcome> {
  const startedAt = Date.now()
  return new Promise((resolve) => {
    const end = (result: LeaseResult | null): void => {
      clearInterval(poll)
      const metrics = {
        durationMs: Date.now() - startedAt,
        outputTail: '',
        peakMemoryBytes: result?.peakMemoryBytes ?? 0,
        peakCpu: result?.meanCpu ?? 0,
        meanCpu: result?.meanCpu ?? 0
      }
      resolve(
        result
          ? { ...metrics, kind: 'exited', exitCode: result.exitCode, signal: null }
          : { ...metrics, kind: 'cancelled' }
      )
    }
    const poll = setInterval(() => !proc.isAlive(ownerPid) && end(null), proc.pollMs)
    poll.unref?.()
    void released.then(end)
    signal.addEventListener(
      'abort',
      () => {
        proc.terminate(ownerPid)
        end(null)
      },
      { once: true }
    )
  })
}

export function createLeaseBook(injected: LeaseProcess | undefined, pollMs: () => number) {
  const proc = injected ?? systemLeaseProcess
  const releases = new Map<string, (result: LeaseResult | null) => void>()
  return {
    async run(job: QueueJob, signal: AbortSignal): Promise<ExecOutcome> {
      const released = new Promise<LeaseResult | null>((resolve) => releases.set(job.id, resolve))
      const outcome = await holdLease(job.lease!.ownerPid, signal, released, {
        ...proc,
        pollMs: injected?.pollMs ?? pollMs()
      })
      releases.delete(job.id)
      return outcome
    },
    release(id: string, result: LeaseResult | null): boolean {
      const done = releases.get(id)
      done?.(result)
      return done !== undefined
    },
    /** Quem esperava vaga e morreu: nunca recebe. */
    orphaned: (jobs: Iterable<QueueJob>): QueueJob[] =>
      [...jobs].filter((j) => j.status === 'waiting' && j.lease && !proc.isAlive(j.lease.ownerPid))
  }
}

const ownerRow = (job: QueueJob): string | undefined =>
  job.lease && `vps-heavy:${job.lease.ownerPid}`

/** A vaga também aparece na fila do script (é o mesmo processo): conta uma vez só. */
export function withoutLeased(external: JobRecord[], active: QueueJob[]): JobRecord[] {
  const leased = new Set(active.map(ownerRow))
  return external.filter((record) => !leased.has(record.jobId))
}

/** A linha do script não ocupa vaga do teto. O script novo diz (`light`, a mesma conta do admit dele);
 *  o antigo só marca ocioso e hold. */
export const lightRow = (row: JobRecord | undefined): boolean =>
  row?.light ?? Boolean(row?.idle || row?.hold)

/** Vagas dadas pelo Orca que não pesam agora: o script ainda barra o dono, ou ele está ocioso. */
export function lightLeases(external: JobRecord[], active: QueueJob[]): Set<string> {
  const rows = new Map(external.map((record) => [record.jobId, record]))
  return new Set(
    active
      .filter((j) => {
        const row = j.status === 'running' ? rows.get(ownerRow(j) ?? '') : undefined
        return (
          (row?.status === 'running' && lightRow(row)) ||
          (row?.status === 'waiting' && row.grantedLease === j.id)
        )
      })
      .map((j) => j.id)
  )
}
