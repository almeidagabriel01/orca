import { describe, expect, it } from 'vitest'
import type {
  HeavyCommandJob,
  HeavyCommandQueue
} from '../../../../../../shared/diagnostics/process-stats-types'
import { pickOverflowRoutes, pickOverflowSuggestion } from './heavy-job-overflow-route'
import type { HeavyMoveHost } from './resource-heavy-job-move'

const READ_AT = 1_000_000
const workspace = { worktreeId: 'w', worktreeName: 'w', repoName: 'r' }

function job(pid: number, over: Partial<HeavyCommandJob> = {}): HeavyCommandJob {
  return {
    pid,
    status: 'waiting',
    slot: null,
    position: 1,
    ordered: true,
    direct: false,
    extra: false,
    queuedAt: READ_AT - 120_000,
    startedAt: null,
    cwd: '/w',
    command: 'pnpm test a.test.ts',
    argv: ['pnpm', 'test'],
    workspace,
    wait: { code: 'memory' },
    estimate: { memMB: 3000, cpu: 2, durationS: 60, samples: 3 },
    ...over
  }
}

function host(id: string, jobs: HeavyCommandJob[], freeMB: number | null): HeavyMoveHost {
  const queue: HeavyCommandQueue = {
    readAt: READ_AT,
    slots: 2,
    controls: true,
    hostname: id,
    jobs,
    capacity:
      freeMB === null
        ? null
        : {
            memAvailMB: freeMB + 1000,
            marginMB: 1000,
            reservedMB: 0,
            cpuBusy: 1,
            ncpu: 8,
            maxCpu: 6,
            cap: 2
          }
  }
  return { id, label: id, queue }
}

const route = (r: { source: HeavyMoveHost; target: HeavyMoveHost; job: HeavyCommandJob }) =>
  `${r.source.id}:${r.job.pid}->${r.target.id}`

describe('pickOverflowRoutes', () => {
  it('moves one eligible job per source to the fitting idle host with most free memory', () => {
    const full = host(
      'vps',
      [
        job(1, { command: 'pnpm detox test', argv: ['pnpm'] }), // device-bound never moves
        job(2, { queuedAt: READ_AT - 30_000 }), // waited < 90 s
        job(3, { wait: { code: 'order' } }), // not a capacity wait
        job(4, { argv: undefined }),
        job(5, { estimate: { memMB: 10000, cpu: 2, durationS: 60, samples: 3 } }), // fits nowhere
        job(6),
        job(7)
      ],
      0
    )
    const hosts = [
      full,
      host('mac', [], 4000),
      host('big', [], 9000),
      host('busy', [job(9, { wait: { code: 'order' } })], 20000), // has its own waiting job
      host('sim', [job(10, { status: 'running', command: 'xcrun simctl boot' })], 20000),
      host('old', [], null) // no capacity reported
    ]
    expect(pickOverflowRoutes(hosts, 0, new Map()).map(route)).toEqual(['vps:6->big'])
    const retry = new Map([[`vps\n6\n${READ_AT - 120_000}`, 1]])
    expect(pickOverflowRoutes(hosts, 0, retry).map(route)).toEqual(['vps:7->big'])
    expect(pickOverflowRoutes(hosts, 1, retry).map(route)).toEqual(['vps:6->big'])
    // A move in flight: neither its source nor its target takes another.
    expect(pickOverflowRoutes(hosts, 0, new Map(), new Set(['vps']))).toEqual([])
    expect(pickOverflowRoutes(hosts, 0, new Map(), new Set(['big'])).map(route)).toEqual([
      'vps:6->mac'
    ])
  })

  it('never moves a device-bound job, even to an idle host', () => {
    const hosts = [
      host(
        'vps',
        [
          job(1, { command: 'pnpm android:run' }),
          job(2, { command: 'adb install x' }),
          job(3, { command: 'pnpm run_ios' })
        ],
        0
      ),
      host('mac', [], 20000)
    ]
    expect(pickOverflowRoutes(hosts, 0, new Map())).toEqual([])
  })
})

describe('pickOverflowSuggestion', () => {
  const pids = (s: ReturnType<typeof pickOverflowSuggestion>) =>
    s && `${s.target.id}:${s.jobs.map((j) => j.pid).join(',')}`
  const full = host(
    'vps',
    [job(1, { command: 'pnpm detox test' }), job(6), job(7), job(8), job(9, { direct: true })],
    0
  )

  it('never offers device-bound jobs nor more than the target has free memory and slots for', () => {
    // 3000 MB each: 9000 free holds three, but cap 2 stops at two.
    expect(pids(pickOverflowSuggestion(full, [full, host('mac', [], 9000)]))).toBe('mac:6,7')
    // 5000 free holds one.
    expect(pids(pickOverflowSuggestion(full, [full, host('mac', [], 5000)]))).toBe('mac:6')
    const busy = host('mac', [job(20, { status: 'running', command: 'pnpm build' })], 9000)
    expect(pids(pickOverflowSuggestion(full, [full, busy]))).toBe('mac:6')
    const sim = host('mac', [job(21, { status: 'running', command: 'xcrun simctl boot' })], 9000)
    expect(pickOverflowSuggestion(full, [full, sim])).toBeNull()
    expect(pickOverflowSuggestion(full, [full, host('mac', [], 2000)])).toBeNull()
  })

  it('skips jobs already tried', () => {
    const skip = new Set([`vps\n6\n${READ_AT - 120_000}`])
    expect(pids(pickOverflowSuggestion(full, [full, host('mac', [], 9000)], skip))).toBe('mac:7,8')
  })
})
