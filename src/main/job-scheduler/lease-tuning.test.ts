import { mkdtempSync, writeFileSync } from 'node:fs'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SCHEDULER_SETTINGS } from '../../shared/job-scheduler/job-scheduler-types'
import { createJobHistoryStore } from './job-history-store'
import type { Executor } from './executor-types'
import { createQueueService } from './queue-service'
import { toJobRecord } from './queue-planning'
import type { QueueJob } from '../../shared/job-scheduler/queue-job-types'

const GB = 1024 ** 3
const queueJob: QueueJob = {
  id: 'a',
  seq: 1,
  manualRank: null,
  command: 'pnpm test',
  cwd: '/r',
  priority: 0,
  hostPref: 'auto',
  status: 'waiting',
  host: null,
  hostLostCount: 0,
  queuedAtMs: 0,
  startedAtMs: null,
  finishedAtMs: null,
  exitCode: null,
  outputTail: '',
  metrics: null
}
// ast-grep-ignore: test-no-real-time-wait -- the queue pumps over real async fs reads; no single condition to wait on
const flush = () => new Promise((resolve) => setTimeout(resolve, 30))

function setup(tuning: Record<string, unknown>, autoConcurrency = true) {
  const dir = mkdtempSync(join(tmpdir(), 'tune-'))
  const slotsFile = join(dir, 'max-jobs')
  const write = (patch: Record<string, unknown>) =>
    writeFileSync(join(dir, 'native.json'), JSON.stringify({ ...tuning, ...patch }))
  writeFileSync(slotsFile, '4')
  write({})
  const settings = {
    ...DEFAULT_SCHEDULER_SETTINGS,
    autoConcurrency,
    seedHistoryPath: '',
    replanIntervalMs: 5
  }
  const host = { clock: 1_000_000, cpu: 0.5, freeBytes: 64 * GB }
  const executor: Executor = {
    host: 'vps',
    isReachable: async () => true,
    run: () => new Promise(() => {})
  }
  const service = createQueueService({
    scheduler: () => settings,
    executors: { vps: executor, mac: executor },
    now: () => host.clock,
    cpuBusy: () => host.cpu,
    hostCapacity: (id, reachable) => ({
      host: id,
      reachable,
      slots: 2,
      freeMemoryBytes: host.freeBytes,
      cpuLoad: 1
    }),
    history: createJobHistoryStore({
      storageDir: () => dir,
      getSettings: () => settings,
      now: () => host.clock
    }),
    leaseProcess: { isAlive: () => true, terminate: () => {}, pollMs: 5 }
  })
  const jobs = Array.from({ length: 8 }, (_, i) =>
    service.submit({
      command: `pnpm job${i}`,
      cwd: '/r',
      lease: { ownerPid: 100 + i, maxJobs: 4, maxJobsFile: slotsFile }
    })
  )
  const running = () => jobs.filter((j) => j.status === 'running')
  /** Passa o tempo em passos, para o ajuste andar um degrau por vez. */
  const pass = async (steps = 6) => {
    for (let i = 0; i < steps; i += 1) {
      host.clock += 61_000
      await service.pump()
      await flush()
    }
  }
  const finish = async (count: number) => {
    for (const job of running().slice(0, count)) {
      service.release(job.id, null)
    }
    await flush()
  }
  return { service, host, write, slotsFile, running, pass, finish }
}

describe('automatic maximum for script leases', () => {
  it('rises one step at a time while healthy and stops at the vps-heavy ceiling', async () => {
    const { service, running, pass } = setup({ minJobs: 2 })
    await flush()
    const first = running().length
    await pass()
    expect(first).toBeLessThan(4)
    expect(running()).toHaveLength(4)
    expect(service.autoMax()).toBe(4)
  })

  it('goes down under CPU or memory pressure, to the editable minimum', async () => {
    for (const pressure of ['cpu', 'memory'] as const) {
      const { service, host, running, pass, finish } = setup({ minJobs: 2 })
      await pass()
      if (pressure === 'cpu') {
        host.cpu = 1
      } else {
        host.freeBytes = GB
      }
      await pass()
      expect(service.autoMax()).toBe(2)
      await finish(4)
      expect(running().length).toBeLessThanOrEqual(2)
    }
  })

  it('never starves the queue: CPU saturated by outside work keeps four jobs running', async () => {
    const { service, host, running, pass } = setup({})
    host.cpu = 1
    await pass()
    await pass()
    const floor = Math.min(4, Math.max(2, Math.round(cpus().length * 0.6)))
    expect(service.autoMax()).toBe(floor)
    expect(running().length).toBeGreaterThanOrEqual(floor)
  })

  it('honours maxJobs from native.json and a lower vps-heavy slots, live', async () => {
    const { service, write, slotsFile, running, pass, finish } = setup({ maxJobs: 3 })
    await pass()
    expect(running()).toHaveLength(3)
    writeFileSync(slotsFile, '1')
    await pass(1)
    expect(service.autoMax()).toBe(1)
    await finish(3)
    expect(running()).toHaveLength(1)
    writeFileSync(slotsFile, '4')
    write({ maxJobs: 4 })
    await pass()
    expect(running()).toHaveLength(4)
  })

  it('stays at the fixed ceiling when turned off in the file or in the settings', async () => {
    for (const { tuning, auto } of [
      { tuning: { autoMax: false }, auto: true },
      { tuning: {}, auto: false }
    ]) {
      const { service, host, running, pass } = setup(tuning, auto)
      host.cpu = 1
      await pass(2)
      expect(running()).toHaveLength(4)
      expect(service.autoMax()).toBeNull()
    }
  })

  it('keeps a lease on the VPS unless the caller can run it on the Mac', () => {
    const pinned = (macCapable: boolean) =>
      toJobRecord({ ...queueJob, lease: { ownerPid: 1, macCapable } }).pinnedHost
    expect([pinned(false), pinned(true)]).toEqual(['vps', undefined])
  })
})
