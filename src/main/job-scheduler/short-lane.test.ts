import { describe, expect, it } from 'vitest'
import { DEFAULT_SCHEDULER_SETTINGS } from '../../shared/job-scheduler/job-scheduler-types'
import type { QueueJob } from '../../shared/job-scheduler/queue-job-types'
import { estimateJob } from './job-estimator'
import { toJobRecord } from './queue-planning'
import type { JobHistory } from './job-history'
import { pickShortJobs, shortJobForMac } from './short-lane'

const GB = 1024 ** 3
const settings = DEFAULT_SCHEDULER_SETTINGS

function job(seq: number, over: Partial<QueueJob> = {}, durationMs = 5000, memory = 0.3 * GB) {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: pickShortJobs reads only the fields built here.
  return {
    id: `j${seq}`,
    seq,
    command: 'pnpm lint',
    cwd: '/r',
    priority: 0,
    hostPref: 'auto',
    status: 'waiting',
    host: null,
    manualRank: null,
    queuedAtMs: seq,
    startedAtMs: null,
    lease: {
      ownerPid: 10 + seq,
      estimate: { durationMs, memoryBytes: memory, cpu: 1, samples: 3 }
    },
    ...over
  } as QueueJob
}
const ids = (jobs: QueueJob[], free = 8 * GB, group: string | null = null, s = settings) =>
  pickShortJobs(jobs, free, s, () => group).map((j) => j.id)

describe('short lane', () => {
  it('admits learned short jobs past a full queue, up to its own slots', () => {
    const long = job(1, { status: 'running' }, 3_000_000, 3 * GB)
    expect(ids([long, job(2), job(3), job(4)])).toEqual(['j2', 'j3'])
    expect(ids([job(1, { status: 'running', short: true }), job(2), job(3)])).toEqual(['j2'])
  })

  it('keeps long, heavy, unproven and grouped jobs waiting, and respects memory', () => {
    expect(ids([job(1, {}, 600_000), job(2, {}, 5000, 7 * GB)])).toEqual([])
    expect(ids([job(1, { lease: { ownerPid: 9 } })])).toEqual([])
    expect(ids([job(1)], 1.6 * GB)).toEqual([])
    expect(ids([job(1, { status: 'running' }), job(2)], 8 * GB, 'g')).toEqual([])
  })

  it('admits a known short job by the memory that fits, not by a fixed 1 GB', () => {
    const long = job(1, { status: 'running' }, 3_000_000, 3 * GB)
    const big = job(2, {}, 5000, 2.4 * GB)
    expect(ids([long, big], 8 * GB)).toEqual(['j2'])
    expect(ids([long, big], 2 * GB)).toEqual([])
    // Teto opcional > 0 volta a limitar.
    expect(ids([long, big], 8 * GB, null, { ...settings, shortLaneMemoryCapBytes: GB })).toEqual([])
  })

  it('respects project priority before manual order in the last free slot', () => {
    const picked = pickShortJobs(
      [job(1, { manualRank: 0 }), job(2)],
      8 * GB,
      { ...settings, shortLaneSlots: 1 },
      () => null,
      new Set(['j2'])
    )
    expect(picked.map((j) => j.id)).toEqual(['j2'])
  })

  it("uses the caller's estimate for planning", () => {
    const estimate = estimateJob(toJobRecord(job(1, {}, 3_000_000, 3 * GB)), {}, settings)
    expect(estimate).toMatchObject({ totalMs: 3_000_000, memoryBytes: 3 * GB, source: 'history' })
  })
})

describe('short lane and the Mac', () => {
  const on = { ...settings, offloadEnabled: true }
  const record = (seq: number) =>
    toJobRecord(
      job(seq, {
        lease: {
          ownerPid: seq,
          macCapable: true,
          estimate: { durationMs: 170_000, memoryBytes: GB, cpu: 1, samples: 8, macSetupMs: 5000 }
        }
      })
    )
  // Outro comando que já rodou nos dois: o Mac levou um décimo do tempo.
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: partial test fixture, only these fields are read
  const history = {
    other: {
      hosts: {
        vps: { successes: 3, emaMs: 200_000 },
        mac: { successes: 1, emaMs: 20_000 }
      }
    }
  } as unknown as JobHistory
  const pick = (records = [record(1)], h = history, s = on) =>
    shortJobForMac(records, new Set(['j1', 'j2']), h, s, 0)

  it('holds back a short job only when the free Mac would finish it first', () => {
    expect(pick()).toBe('j1')
    // Sem nenhuma medida do Mac, vale o ajuste (mesma velocidade): a VPS livre ganha.
    expect(pick([record(1)], {})).toBeUndefined()
    expect(pick([record(1)], history, settings)).toBeUndefined()
    const busy = { ...record(2), status: 'running' as const, host: 'mac' as const }
    expect(pick([busy, record(1)])).toBeUndefined()
  })
})
