// Vaga concedida: quem roda o comando é o próprio chamador (o script da fila), fora do Orca.
// Reiniciar o Orca não mata o job; a vaga some quando o dono solta ou morre.
import { readFile } from 'node:fs/promises'
import type {
  HostCapacity,
  JobRecord,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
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

/** A vaga também aparece na fila do script (é o mesmo processo): conta uma vez só. */
export function withoutLeased(external: JobRecord[], active: QueueJob[]): JobRecord[] {
  const leased = new Set(active.map((j) => j.lease && `vps-heavy:${j.lease.ownerPid}`))
  return external.filter((record) => !leased.has(record.jobId))
}

/** O arquivo vale na hora (`vps-heavy slots` muda também para quem já espera). */
async function ceilingOf(lease: NonNullable<QueueJob['lease']>): Promise<number> {
  try {
    const now = lease.maxJobsFile ? Number((await readFile(lease.maxJobsFile, 'utf8')).trim()) : 0
    if (Number.isInteger(now) && now > 0) {
      return now
    }
  } catch {
    // Sem arquivo: o valor do pedido.
  }
  return lease.maxJobs ?? 0
}

/** Com vagas pedidas pelo script, o teto é o dele (`vps-heavy slots`): ele confere cada uma. */
export async function leaseCeiling(
  cap: HostCapacity,
  settings: SchedulerSettings,
  active: QueueJob[]
): Promise<{ vpsCap: HostCapacity; planning: SchedulerSettings }> {
  const ceilings = await Promise.all(active.flatMap((j) => (j.lease ? [ceilingOf(j.lease)] : [])))
  const slots = Math.max(0, ...ceilings)
  // Faixa rápida e afins têm vagas próprias no script: não gastam o teto pesado.
  const own = active.filter((j) => j.status === 'running' && j.lease?.immediate).length
  return slots
    ? { vpsCap: { ...cap, slots: slots + own }, planning: { ...settings, autoConcurrency: false } }
    : { vpsCap: cap, planning: settings }
}
