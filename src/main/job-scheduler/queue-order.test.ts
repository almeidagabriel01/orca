import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SCHEDULER_SETTINGS as S,
  type JobRecord
} from '../../shared/job-scheduler/job-scheduler-types'
import type { QueueJob } from '../../shared/job-scheduler/queue-job-types'
import { planJobs } from './job-planner'
import { computeSignature } from './job-signature'
import { reorderWaiting } from './queue-planning'
import { withProjectPriority } from './vps-heavy-config'

const qj = (id: string, seq: number, cwd = '/w/workspaces/repo/b'): QueueJob => ({
  id,
  seq,
  manualRank: null,
  command: `cmd ${id}`,
  cwd,
  priority: 0,
  hostPref: 'auto',
  status: 'waiting',
  host: null,
  hostLostCount: 0,
  queuedAtMs: seq,
  startedAtMs: null,
  finishedAtMs: null,
  exitCode: null,
  outputTail: '',
  metrics: null
})
const ids = (jobs: QueueJob[]): string[] =>
  [...jobs].sort((a, b) => a.manualRank! - b.manualRank!).map((j) => j.id)

describe('reorderWaiting', () => {
  it('moves to an absolute index, whatever arrived meanwhile', () => {
    const jobs = ['a', 'b', 'c', 'd'].map((id, i) => qj(id, i))
    reorderWaiting(jobs, 'd', 'top')
    reorderWaiting(jobs, 'a', 2)
    expect(ids(jobs)).toEqual(['d', 'b', 'a', 'c'])
  })

  it('keeps project-priority jobs ahead and the manual order within each group', () => {
    const jobs = [
      qj('a', 0),
      qj('p1', 1, '/w/workspaces/hot/b'),
      qj('b', 2),
      qj('p2', 3, '/w/workspaces/hot/b')
    ]
    const isProject = (j: QueueJob): boolean => j.cwd.includes('/hot/')
    reorderWaiting(jobs, 'b', 'top', isProject)
    // Display order = projects first, then manual order.
    const shown = [...jobs].sort(
      (x, y) => Number(isProject(y)) - Number(isProject(x)) || x.manualRank! - y.manualRank!
    )
    expect(shown.map((j) => j.id)).toEqual(['p1', 'p2', 'b', 'a'])
  })
})

describe('planJobs order', () => {
  const rec = (id: string, repo: string, over: Partial<JobRecord> = {}): JobRecord => ({
    jobId: id,
    signature: { ...computeSignature(`cmd ${id}`, `/w/workspaces/${repo}/b`) },
    command: `cmd ${id}`,
    cwd: `/w/workspaces/${repo}/b`,
    status: 'waiting',
    queuedAtMs: 0,
    startedAtMs: null,
    priority: 0,
    exclusiveGroup: null,
    host: 'vps',
    memoryBytes: null,
    ...over
  })
  const cap = {
    host: 'vps' as const,
    reachable: true,
    slots: 1,
    freeMemoryBytes: 64 * 1024 ** 3,
    cpuLoad: 0
  }
  const order = (jobs: JobRecord[]): string[] =>
    planJobs(jobs, [cap], {}, S, 1000)
      .sort((a, b) => a.position - b.position)
      .map((e) => e.jobId)

  it('recognizes a nested project and applies the configured boost once', () => {
    const signature = computeSignature('pnpm test', '/home/user/projects/team/api/packages/web')
    expect(
      withProjectPriority(
        rec('p', 'api', { signature, priority: 7 }),
        new Map([['api', null]]),
        200
      )
    ).toMatchObject({ priority: 207, projectPriority: 'api' })
  })

  it('project priority beats a manual rank; a new unranked job stays behind ranked ones', () => {
    const projects = new Map<string, number | null>([['hot', null]])
    const jobs = [
      rec('manual', 'cold', { manualRank: 0 }),
      rec('fresh', 'cold', { queuedAtMs: 500 }),
      withProjectPriority(rec('hot', 'hot', { queuedAtMs: 900 }), projects)
    ]
    expect(order(jobs)).toEqual(['hot', 'manual', 'fresh'])
  })

  it('keeps the same order across replans while free memory swings', () => {
    const GB = 1024 ** 3
    const est = (memGB: number, min: number) => ({
      estimate: { durationMs: min * 60_000, memoryBytes: memGB * GB, cpu: 1, samples: 5 }
    })
    const jobs = [
      rec('run', 'r', { status: 'running', startedAtMs: 0, memoryBytes: 2 * GB, ...est(2, 30) }),
      rec('big', 'r', { queuedAtMs: 0, ...est(6, 10) }),
      rec('mid', 'r', { queuedAtMs: 10, ...est(3, 12) }),
      rec('small', 'r', { queuedAtMs: 20, ...est(1, 14) })
    ]
    const seen = new Set<string>()
    for (let r = 0; r < 10; r++) {
      const free = [8, 2, 4, 1.5, 7][r % 5] * GB
      const plan = planJobs(jobs, [{ ...cap, slots: 3, freeMemoryBytes: free }], {}, S, 1000 + r)
      seen.add(
        plan
          .sort((a, b) => a.position - b.position)
          .map((e) => e.jobId)
          .join(',')
      )
    }
    expect([...seen]).toEqual(['run,big,mid,small'])
  })
})
