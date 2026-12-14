import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SCHEDULER_SETTINGS } from '../../shared/job-scheduler/job-scheduler-types'
import { createJobHistoryStore } from './job-history-store'
import type { Executor } from './executor-types'
import { createQueueService } from './queue-service'

// A fila carrega o histórico do disco e replaneja sozinha: espera a condição, não um tempo fixo (sob carga demora).
const until = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 5 })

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
    await until(() => expect(a.status).toBe('running'))
    // A fila já olhou de novo: o segundo continua esperando.
    await service.pump()
    expect(b.status).toBe('waiting')
    expect(service.release(a.id, { exitCode: 3, peakMemoryBytes: 5 })).toBe(true)
    await until(() => expect(b.status).toBe('running'))
    expect([a.status, a.exitCode]).toEqual(['failed', 3])
    expect(spawned).toEqual([])
  })

  it('frees the slot when the owner dies without releasing', async () => {
    const { alive, lease } = setup()
    const a = lease(11)
    const b = lease(22)
    await until(() => expect(a.status).toBe('running'))
    alive.delete(11)
    await until(() => expect([a.status, b.status]).toEqual(['cancelled', 'running']))
  })

  it('drops a waiting lease whose owner died, and never grants it', async () => {
    const { service, alive, lease } = setup()
    const a = lease(11)
    const b = lease(22)
    await until(() => expect(a.status).toBe('running'))
    alive.delete(22)
    await until(() => expect(b.status).toBe('cancelled'))
    await service.pump()
    expect(b.startedAtMs).toBeNull()
  })

  it('uses the ceiling the caller sends instead of the native slot count', async () => {
    const { service } = setup()
    const jobs = [11, 22, 33].map((ownerPid) =>
      service.submit({ command: `pnpm ${ownerPid}`, cwd: '/r', lease: { ownerPid, maxJobs: 2 } })
    )
    await until(() => expect(jobs[1]!.status).toBe('running'))
    await service.pump()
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
    await until(() => expect(jobs[0]!.status).toBe('running'))
    await service.pump()
    expect(jobs.map((job) => job.status)).toEqual(['running', 'waiting', 'waiting'])
    writeFileSync(file, '3')
    await until(() =>
      expect(jobs.map((job) => job.status)).toEqual(['running', 'running', 'running'])
    )
  })

  it('a lease asked again keeps the place of when the job first came (queuedAtMs)', async () => {
    let clock = 1000
    const { service, lease } = setup(() => clock)
    const running = lease(11)
    await until(() => expect(running.status).toBe('running'))
    clock = 2000
    const later = lease(22)
    clock = 3000
    // O dono do 33 entrou antes do 22 e pede de novo (nova tentativa do Mac): o lugar é o de 1500.
    const again = service.submit({
      command: 'pnpm 33',
      cwd: '/r',
      lease: { ownerPid: 33, queuedAtMs: 1500 }
    })
    // Nunca no futuro.
    const future = service.submit({
      command: 'x',
      cwd: '/r',
      lease: { ownerPid: 11, queuedAtMs: 9e12 }
    })
    expect([again.queuedAtMs, future.queuedAtMs]).toEqual([1500, 3000])
    service.cancel(future.id) // outro comando, outra estimativa: fora da disputa
    service.release(running.id, null)
    await until(() => expect(again.status).toBe('running'))
    expect(later.status).toBe('waiting')
  })

  it('honours move top/bottom and keeps a priority job ahead after a move', async () => {
    const { service, lease } = setup()
    const running = lease(11)
    const b = lease(22)
    const c = lease(33)
    await until(() => expect(running.status).toBe('running'))
    service.move(c.id, 'top')
    const urgent = service.submit({
      command: 'release',
      cwd: '/r',
      priority: 100,
      lease: { ownerPid: 11 }
    })
    service.release(running.id, null)
    await until(() => expect(urgent.status).toBe('running'))
    await service.pump()
    expect([c.status, b.status]).toEqual(['waiting', 'waiting'])
    service.move(c.id, 'bottom')
    service.release(urgent.id, null)
    await until(() => expect(b.status).toBe('running'))
    await service.pump()
    expect(c.status).toBe('waiting')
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
    await until(() => expect(heavy.status).toBe('running'))
  })

  it('keeps a priority job ahead of one that has waited past maxWaitMs', async () => {
    let clock = 1_000
    const { service, lease } = setup(() => clock)
    const running = lease(11)
    const old = lease(22)
    await until(() => expect(running.status).toBe('running'))
    clock += DEFAULT_SCHEDULER_SETTINGS.maxWaitMs + 1
    const urgent = service.submit({
      command: 'release',
      cwd: '/r',
      priority: 100,
      lease: { ownerPid: 33 }
    })
    service.release(running.id, null)
    await until(() => expect(urgent.status).toBe('running'))
    await service.pump()
    expect(old.status).toBe('waiting')
  })

  it('grants an immediate lease with the host full', async () => {
    const { lease } = setup()
    const a = lease(11)
    await until(() => expect(a.status).toBe('running'))
    expect(lease(22, true).status).toBe('running')
  })

  it('cancel on a running lease signals the owner', async () => {
    const { service, killed, lease } = setup()
    const a = lease(11)
    await until(() => expect(a.status).toBe('running'))
    expect(service.cancel(a.id)).toBe(true)
    await until(() => expect([killed, a.status]).toEqual([[11], 'cancelled']))
  })

  it('release without a result abandons a waiting or granted lease and signals nobody', async () => {
    const { service, killed, lease } = setup()
    const a = lease(11)
    const b = lease(22)
    await until(() => expect(a.status).toBe('running'))
    expect(service.release(b.id, null)).toBe(true)
    expect(service.release(a.id, null)).toBe(true)
    await until(() => expect([a.status, b.status]).toEqual(['cancelled', 'cancelled']))
    await service.pump()
    expect(killed).toEqual([])
  })
})
