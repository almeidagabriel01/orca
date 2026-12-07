import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SCHEDULER_SETTINGS } from '../../shared/job-scheduler/job-scheduler-types'
import { createJobHistoryStore } from './job-history-store'
import type { Executor } from './executor-types'
import { createQueueService } from './queue-service'

// ast-grep-ignore: test-no-real-time-wait -- the queue pumps over real async fs history loads; no single condition to wait on
const flush = () => new Promise((resolve) => setTimeout(resolve, 20))

function setup(now?: () => number) {
  const settings = {
    ...DEFAULT_SCHEDULER_SETTINGS,
    slotsPerHost: { vps: 1, mac: 1 },
    autoConcurrency: false,
    seedHistoryPath: '',
    replanIntervalMs: 5
  }
  const spawned: string[] = []
  const executor: Executor = {
    host: 'vps',
    isReachable: async () => true,
    run: async (request) => {
      spawned.push(request.command)
      return new Promise(() => {})
    }
  }
  const alive = new Set([11, 22, 33])
  const killed: number[] = []
  const service = createQueueService({
    now,
    scheduler: () => settings,
    executors: { vps: executor, mac: executor },
    hostCapacity: (host, reachable) => ({
      host,
      reachable,
      slots: 1,
      freeMemoryBytes: 64 * 1024 ** 3,
      cpuLoad: 0
    }),
    history: createJobHistoryStore({
      storageDir: () => mkdtempSync(join(tmpdir(), 'lease-')),
      getSettings: () => settings
    }),
    leaseProcess: {
      isAlive: (pid) => alive.has(pid),
      terminate: (pid) => killed.push(pid),
      pollMs: 5
    }
  })
  const lease = (ownerPid: number, immediate = false) =>
    service.submit({
      command: `pnpm ${ownerPid}`,
      cwd: '/r',
      lease: { ownerPid, ...(immediate ? { immediate } : {}) }
    })
  return { service, spawned, alive, killed, lease }
}

describe('queue leases (the caller runs the command)', () => {
  it('grants one slot at a time, never spawns, and frees it on release', async () => {
    const { service, spawned, lease } = setup()
    const a = lease(11)
    const b = lease(22)
    await flush()
    expect([a.status, b.status]).toEqual(['running', 'waiting'])
    expect(service.release(a.id, { exitCode: 3, peakMemoryBytes: 5 })).toBe(true)
    await flush()
    expect([a.status, a.exitCode, b.status]).toEqual(['failed', 3, 'running'])
    expect(spawned).toEqual([])
  })

  it('frees the slot when the owner dies without releasing', async () => {
    const { alive, lease } = setup()
    const a = lease(11)
    const b = lease(22)
    await flush()
    alive.delete(11)
    await flush()
    expect([a.status, b.status]).toEqual(['cancelled', 'running'])
  })

  it('drops a waiting lease whose owner died, and never grants it', async () => {
    const { alive, lease } = setup()
    lease(11)
    const b = lease(22)
    await flush()
    alive.delete(22)
    await flush()
    expect(b.status).toBe('cancelled')
  })

  it('uses the ceiling the caller sends instead of the native slot count', async () => {
    const { service } = setup()
    const jobs = [11, 22, 33].map((ownerPid) =>
      service.submit({ command: `pnpm ${ownerPid}`, cwd: '/r', lease: { ownerPid, maxJobs: 2 } })
    )
    await flush()
    expect(jobs.map((job) => job.status)).toEqual(['running', 'running', 'waiting'])
  })

  it('follows a ceiling raised in the file for jobs already waiting', async () => {
    const { service } = setup()
    const file = join(mkdtempSync(join(tmpdir(), 'ceil-')), 'max-jobs')
    writeFileSync(file, '1')
    const jobs = [11, 22, 33].map((ownerPid) =>
      service.submit({
        command: `pnpm ${ownerPid}`,
        cwd: '/r',
        lease: { ownerPid, maxJobs: 1, maxJobsFile: file }
      })
    )
    await flush()
    expect(jobs.map((job) => job.status)).toEqual(['running', 'waiting', 'waiting'])
    writeFileSync(file, '3')
    await flush()
    expect(jobs.map((job) => job.status)).toEqual(['running', 'running', 'running'])
  })

  it('honours move top/bottom and keeps a priority job ahead after a move', async () => {
    const { service, lease } = setup()
    const running = lease(11)
    const b = lease(22)
    const c = lease(33)
    await flush()
    service.move(c.id, 'top')
    const urgent = service.submit({
      command: 'release',
      cwd: '/r',
      priority: 100,
      lease: { ownerPid: 11 }
    })
    service.release(running.id, null)
    await flush()
    expect([urgent.status, c.status, b.status]).toEqual(['running', 'waiting', 'waiting'])
    service.move(c.id, 'bottom')
    service.release(urgent.id, null)
    await flush()
    expect([b.status, c.status]).toEqual(['running', 'waiting'])
  })

  it('does not let an immediate lease use up the heavy ceiling', async () => {
    const { service } = setup()
    service.submit({
      command: 'fast',
      cwd: '/r',
      lease: { ownerPid: 11, immediate: true, maxJobs: 1 }
    })
    const heavy = service.submit({
      command: 'heavy',
      cwd: '/r',
      lease: { ownerPid: 22, maxJobs: 1 }
    })
    await flush()
    expect(heavy.status).toBe('running')
  })

  it('keeps a priority job ahead of one that has waited past maxWaitMs', async () => {
    let clock = 1_000
    const { service, lease } = setup(() => clock)
    const running = lease(11)
    const old = lease(22)
    await flush()
    clock += DEFAULT_SCHEDULER_SETTINGS.maxWaitMs + 1
    const urgent = service.submit({
      command: 'release',
      cwd: '/r',
      priority: 100,
      lease: { ownerPid: 33 }
    })
    service.release(running.id, null)
    await flush()
    expect([urgent.status, old.status]).toEqual(['running', 'waiting'])
  })

  it('grants an immediate lease with the host full', async () => {
    const { lease } = setup()
    lease(11)
    await flush()
    expect(lease(22, true).status).toBe('running')
  })

  it('cancel on a running lease signals the owner', async () => {
    const { service, killed, lease } = setup()
    const a = lease(11)
    await flush()
    expect(service.cancel(a.id)).toBe(true)
    await flush()
    expect([killed, a.status]).toEqual([[11], 'cancelled'])
  })

  it('release without a result abandons a waiting or granted lease and signals nobody', async () => {
    const { service, killed, lease } = setup()
    const a = lease(11)
    const b = lease(22)
    await flush()
    expect(service.release(b.id, null)).toBe(true)
    expect(service.release(a.id, null)).toBe(true)
    await flush()
    expect([a.status, b.status, killed]).toEqual(['cancelled', 'cancelled', []])
  })
})
