import { describe, expect, it } from 'vitest'
import { DEFAULT_SCHEDULER_SETTINGS } from '../../shared/job-scheduler/job-scheduler-types'
import type { QueueJob } from '../../shared/job-scheduler/queue-job-types'
import { estimateJob } from './job-estimator'
import { toJobRecord } from './queue-planning'
import { pickShortJobs } from './short-lane'

const GB = 1024 ** 3
const settings = DEFAULT_SCHEDULER_SETTINGS

function job(seq: number, over: Partial<QueueJob> = {}, durationMs = 5000, memory = 0.3 * GB) {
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
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: pickShortJobs reads only the fields built here.
  } as QueueJob
}
const ids = (jobs: QueueJob[], free = 8 * GB, group: string | null = null) =>
  pickShortJobs(jobs, free, settings, () => group).map((j) => j.id)

describe('short lane', () => {
  it('admits learned short jobs past a full queue, up to its own slots', () => {
    const long = job(1, { status: 'running' }, 3_000_000, 3 * GB)
    expect(ids([long, job(2), job(3), job(4)])).toEqual(['j2', 'j3'])
    expect(ids([job(1, { status: 'running', short: true }), job(2), job(3)])).toEqual(['j2'])
  })

  it('keeps long, heavy, unproven and grouped jobs waiting, and respects memory', () => {
    expect(ids([job(1, {}, 600_000), job(2, {}, 5000, 3 * GB)])).toEqual([])
    expect(ids([job(1, { lease: { ownerPid: 9 } })])).toEqual([])
    expect(ids([job(1)], 1.6 * GB)).toEqual([])
    expect(ids([job(1, { status: 'running' }), job(2)], 8 * GB, 'g')).toEqual([])
  })

  it("uses the caller's estimate for planning", () => {
    const estimate = estimateJob(toJobRecord(job(1, {}, 3_000_000, 3 * GB)), {}, settings)
    expect(estimate).toMatchObject({ totalMs: 3_000_000, memoryBytes: 3 * GB, source: 'history' })
  })
})
