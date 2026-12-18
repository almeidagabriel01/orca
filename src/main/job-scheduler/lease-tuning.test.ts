import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SCHEDULER_SETTINGS,
  type HostCapacity,
  type JobRecord
} from '../../shared/job-scheduler/job-scheduler-types'
import { parseHeavyQueueJob } from '../memory/host-heavy-command-queue'
import { stepConcurrency } from './job-concurrency'
import { seedFromVpsHeavy } from './job-history-seed'
import { createJobHistoryStore } from './job-history-store'
import type { Executor } from './executor-types'
import { flushLeaseLogs, leasePlanning } from './lease-tuning'
import { createQueueService } from './queue-service'
import { toJobRecord } from './queue-planning'
import { heavyQueueToJobRecords } from './vps-heavy-adapter'
import { readBrakeFloor } from './vps-heavy-brake-state'
import { planInputs } from './vps-heavy-config'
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

function setup(
  tuning: Record<string, unknown>,
  autoConcurrency = true,
  { count = 8, slots = '4' }: { count?: number; slots?: string } = {}
) {
  const dir = mkdtempSync(join(tmpdir(), 'tune-'))
  const slotsFile = join(dir, 'max-jobs')
  const write = (patch: Record<string, unknown>) =>
    writeFileSync(join(dir, 'native.json'), JSON.stringify({ ...tuning, ...patch }))
  writeFileSync(slotsFile, slots)
  write({})
  const settings = {
    ...DEFAULT_SCHEDULER_SETTINGS,
    autoConcurrency,
    seedHistoryPath: '',
    replanIntervalMs: 60_000
  }
  const host = { clock: 1_000_000, cpu: 0.5, freeBytes: 64 * GB }
  /** Linhas do `vps-heavy ls --json` que o script mostra agora. */
  const rows: Record<string, unknown>[] = []
  const executor: Executor = {
    host: 'vps',
    isReachable: async () => true,
    run: () => new Promise(() => {})
  }
  const service = createQueueService({
    scheduler: () => settings,
    planInputs,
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
    leaseProcess: { isAlive: () => true, terminate: () => {}, pollMs: 5 },
    externalJobs: async () =>
      heavyQueueToJobRecords({
        readAt: host.clock,
        slots: 4,
        controls: true,
        jobs: rows.flatMap((row) => parseHeavyQueueJob(row) ?? [])
      })
  })
  const jobs = Array.from({ length: count }, (_, i) =>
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
      await flushLeaseLogs()
    }
  }
  const finish = async (count: number) => {
    const released = running().slice(0, count)
    for (const job of released) {
      service.release(job.id, null)
    }
    await Promise.all(released.map((job) => service.wait(job.id)))
    await service.pump()
  }
  /** Estado do freio como o script grava, no relógio falso. */
  const brake = (state: Record<string, unknown>) =>
    writeFileSync(
      join(dir, 'brake-state.json'),
      JSON.stringify({ ts: host.clock / 1000, enabled: true, ...state })
    )
  return { service, host, dir, jobs, rows, write, brake, slotsFile, running, pass, finish }
}

describe('automatic maximum for script leases', () => {
  it('rises one step at a time while healthy and stops at the vps-heavy ceiling', async () => {
    const { service, running, pass } = setup({ minJobs: 2 })
    await service.pump()
    const first = running().length
    await pass()
    expect(first).toBeLessThan(4)
    expect(running()).toHaveLength(4)
    expect(service.autoMax()).toBe(4)
  })

  it('goes down under CPU with measured pressure or memory, to the editable minimum', async () => {
    for (const pressure of ['cpu', 'memory'] as const) {
      // Estado do freio vale o teste inteiro (o relógio falso anda 61 s por passo).
      const { service, host, running, pass, finish, brake } = setup({
        minJobs: 2,
        brake: { stateMaxAgeS: 1e9 }
      })
      await pass()
      if (pressure === 'cpu') {
        host.cpu = 1
        brake({ over: false, signals: { mem: 5, availMB: 30_000 } })
      } else {
        host.freeBytes = GB
      }
      await pass()
      expect(service.autoMax()).toBe(2)
      await finish(4)
      expect(running().length).toBeLessThanOrEqual(2)
    }
  })

  it('never lowers for CPU alone: saturated by outside work, it keeps every slot', async () => {
    const { service, host, running, pass, brake } = setup({
      minJobs: 2,
      brake: { stateMaxAgeS: 1e9 }
    })
    await pass()
    host.cpu = 1
    // CPU saturated without measured pressure (CPU PSI below slowPsi=60, no mem/IO pressure).
    brake({ over: false, signals: { cpu: 50, mem: 0, availMB: 30_000 } })
    await pass()
    expect(service.autoMax()).toBe(4)
    expect(running()).toHaveLength(4)
  })

  it('logs each change of the maximum and tells the script why it holds', async () => {
    const { dir, pass } = setup({ minJobs: 2 })
    await pass()
    const lines = readFileSync(join(dir, 'automax.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(lines.map((l) => [l.prev, l.autoMax])).toEqual([
      [null, 2],
      [2, 3],
      [3, 4]
    ])
    expect(lines[2]).toMatchObject({ cpu: 0.5, pressure: null, light: 0, brake: null })
    expect(JSON.parse(readFileSync(join(dir, 'orca-queue.json'), 'utf8'))).toEqual({
      autoMax: 4,
      running: 4,
      cap: 4,
      why: 'teto'
    })
  })

  it('a lease the script still holds, or an idle one, frees its slot for the next job', async () => {
    for (const owner of [
      { status: 'waiting', sched: 2 },
      { status: 'running', startedAt: 1000, hold: true },
      { status: 'running', startedAt: 1000, idle: true }
    ]) {
      const { jobs, rows, running, pass } = setup({ minJobs: 3, maxJobs: 3 }, true, {
        count: 4,
        slots: '3'
      })
      await pass(1)
      expect(running()).toHaveLength(3)
      // Script antigo (sem nativeId/sched ou idle): a vaga segue ocupada.
      rows.push({ pid: 100, queuedAt: 1, cwd: '/r', command: 'pnpm job0', status: 'waiting' })
      await pass(1)
      expect(jobs[3]!.status).toBe('waiting')
      rows.splice(0, 1, { ...rows[0], ...owner, nativeId: jobs[0]!.id })
      await pass(1)
      expect(jobs[3]!.status).toBe('running')
    }
  })

  it('counts the capped slots like the script: extra and fast-lane rows hold none', async () => {
    const { dir, jobs, rows, running, pass, finish } = setup({ minJobs: 3, maxJobs: 3 }, true, {
      count: 4,
      slots: '3'
    })
    await pass(1)
    expect(running()).toHaveLength(3)
    // `run-now --extra` (vaga do Orca já devolvida) e faixa rápida sem vaga do Orca: o script não os conta no teto.
    for (const [pid, extra] of [
      [900, { extra: true }],
      [901, { lane: 'fast' }]
    ] as const) {
      rows.push({
        pid,
        queuedAt: 1,
        startedAt: 1000,
        cwd: '/r',
        command: `pnpm outro${pid}`,
        status: 'running',
        light: true,
        ...extra
      })
    }
    await pass(1)
    expect(JSON.parse(readFileSync(join(dir, 'orca-queue.json'), 'utf8')).running).toBe(3)
    await finish(1)
    await pass(1)
    expect(jobs[3]!.status).toBe('running')
  })

  it('reads priorities and short-lane settings from the same directory as the lease', async () => {
    const { dir, slotsFile } = setup(
      { projectBoost: 250, brake: { shortMaxMB: 2400, shortExtra: 1 } },
      true,
      { count: 0 }
    )
    writeFileSync(
      join(dir, 'priorities.json'),
      JSON.stringify({ projects: { r: { until: null } } })
    )
    const { records, settings } = await planInputs(
      DEFAULT_SCHEDULER_SETTINGS,
      1000,
      [toJobRecord(queueJob)],
      [],
      slotsFile
    )
    expect(records[0]).toMatchObject({ priority: 250, projectPriority: 'r' })
    expect(settings.shortLaneMemoryCapBytes).toBe(2400 * 1024 ** 2)
    expect(settings.shortLaneSlots).toBe(1)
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

describe('CPU, pressure and the brake', () => {
  const cap = (over: Partial<HostCapacity>): HostCapacity => ({
    host: 'vps',
    reachable: true,
    slots: 4,
    freeMemoryBytes: 64 * GB,
    cpuLoad: 1,
    ...over
  })
  const rec = (status: 'running' | 'waiting'): JobRecord => ({
    ...toJobRecord({ ...queueJob, status }),
    jobId: Math.random().toString(36)
  })
  const two = [rec('running'), rec('running'), rec('waiting')]
  const S = { ...DEFAULT_SCHEDULER_SETTINGS, concurrencyFloor: { vps: 1, mac: 1 } }
  const start = { vps: { limit: 4, changedMs: 0, holdUntilMs: 0, slowdown: 1 } }
  const step = (c: HostCapacity) => stepConcurrency(start, c, two, {}, S, 600_000).vps!.limit

  it('lowers on memory, or on CPU only with measured pressure', () => {
    expect(step(cap({}))).toBe(4)
    expect(step(cap({ pressure: false }))).toBe(4)
    expect(step(cap({ pressure: true }))).toBe(3)
    expect(step(cap({ freeMemoryBytes: 0 }))).toBeLessThan(4)
  })

  it('a CPU-only brake leaves the slots to the script; a memory brake holds what really runs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brake-'))
    const slotsFile = join(dir, 'max-jobs')
    writeFileSync(slotsFile, '4')
    writeFileSync(join(dir, 'native.json'), JSON.stringify({ autoMax: false }))
    const now = 2_000_000_000_000
    const brake = (state: object) =>
      writeFileSync(
        join(dir, 'brake-state.json'),
        JSON.stringify({ ts: now / 1000, enabled: true, over: true, ...state })
      )
    const lease = { ownerPid: 1, maxJobs: 4, maxJobsFile: slotsFile }
    const active: QueueJob[] = ['a', 'b', 'c'].map((id) => ({
      ...queueJob,
      id,
      status: 'running',
      lease
    }))
    const slotsWith = async () => {
      const floor = await readBrakeFloor(dir, now)
      const plan = await leasePlanning(
        cap({}),
        { ...DEFAULT_SCHEDULER_SETTINGS, autoConcurrency: false },
        active,
        () => 0.5,
        floor,
        { light: new Set(['c']), nowMs: now }
      )
      return plan.vpsCap.slots
    }
    brake({ cpuOnly: true })
    // Sem limite do Orca: o teto inteiro mais a vaga leve.
    expect(await slotsWith()).toBe(5)
    brake({ cpuOnly: false, why: ['memória'] })
    // Dois rodando de verdade (o leve fica fora) mais a vaga leve.
    expect(await slotsWith()).toBe(3)
  })

  it('brake room without a lease: floor minus what really runs, counting script jobs', async () => {
    const room = async (floor: number | null, active: QueueJob[], scriptRunning = 0) =>
      (
        await leasePlanning(cap({}), DEFAULT_SCHEDULER_SETTINGS, active, () => 0.5, floor, {
          scriptRunning
        })
      ).vpsCap.brakeRoom
    const running: QueueJob = { ...queueJob, status: 'running', host: 'vps' }
    expect(await room(null, [])).toBeUndefined()
    expect(await room(0, [])).toBe(0)
    expect(await room(1, [])).toBe(1)
    expect(await room(1, [running])).toBe(0)
    expect(await room(1, [], 1)).toBe(0)
    // Na faixa rápida não conta como pesado.
    expect(await room(1, [{ ...running, short: true }])).toBe(1)
  })
})

describe('seed from the script history', () => {
  it('skips script events (rc 75, hold), which are not runs', () => {
    const row = { t: 1, k: 'pnpm test', proj: 'r', memMB: 100, cpu: 1, durationS: 60, rc: 0 }
    const text = [row, { ...row, k: 'pnpm build', rc: 75, kind: 'rc75' }]
      .map((r) => JSON.stringify(r))
      .join('\n')
    const seeded = seedFromVpsHeavy({}, text, DEFAULT_SCHEDULER_SETTINGS, 2000)
    expect(Object.keys(seeded)).toEqual(['r::pnpm test'])
  })
})
