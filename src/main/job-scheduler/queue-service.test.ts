import { describe, expect, it } from 'vitest'
import { DEFAULT_SCHEDULER_SETTINGS } from '../../shared/job-scheduler/job-scheduler-types'
import type { HostId } from '../../shared/job-scheduler/job-scheduler-types'
import { DEFAULT_EXECUTION_SETTINGS } from './execution-settings'
import type { ExecOutcome, Executor } from './executor-types'
import { createQueueService } from './queue-service'
import { parsePs, treeUsage } from './process-metrics'
import { heavyQueueToJobRecords } from './vps-heavy-adapter'
import { buildRemoteCommand, createRemoteExecutor, parseRemoteOutput } from './remote-executor'
import { parseQueueRunArgs } from '../../cli/queue/queue'

const ok = (code = 0): ExecOutcome => ({
  kind: 'exited',
  exitCode: code,
  signal: null,
  durationMs: 5,
  outputTail: 'out',
  peakMemoryBytes: 10,
  peakCpu: 1,
  meanCpu: 1
})
const lost: ExecOutcome = {
  kind: 'host-lost',
  reason: 'x',
  durationMs: 1,
  outputTail: '',
  peakMemoryBytes: 0,
  peakCpu: 0,
  meanCpu: 0
}

function fake(host: HostId, reachable: boolean, results: ExecOutcome[]) {
  const ran: string[] = []
  const gates: (() => void)[] = []
  const executor: Executor = {
    host,
    isReachable: async () => reachable,
    run: async (req, signal) => {
      ran.push(req.command)
      await new Promise<void>((resolve) => {
        gates.push(resolve)
        signal.addEventListener('abort', () => resolve())
      })
      return signal.aborted ? { ...ok(), kind: 'cancelled' } : (results.shift() ?? ok())
    }
  }
  return { executor, ran, release: () => gates.shift()?.() }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 5))
function setup(
  opts: { macReachable?: boolean; offload?: boolean; macResults?: ExecOutcome[] } = {}
) {
  const vps = fake('vps', true, [])
  const mac = fake('mac', opts.macReachable ?? true, opts.macResults ?? [])
  const finished: string[] = []
  const service = createQueueService({
    execution: DEFAULT_EXECUTION_SETTINGS,
    scheduler: () => ({
      ...DEFAULT_SCHEDULER_SETTINGS,
      offloadEnabled: opts.offload ?? false,
      slotsPerHost: { vps: 1, mac: 1 }
    }),
    executors: { vps: vps.executor, mac: mac.executor },
    onFinished: (job) => finished.push(job.id)
  })
  return { service, vps, mac, finished }
}

describe('queue service', () => {
  it('runs one at a time on the VPS and the next starts after', async () => {
    const { service, vps } = setup()
    const a = service.submit({ command: 'pnpm a', cwd: '/r' })
    const b = service.submit({ command: 'pnpm b', cwd: '/r' })
    await flush()
    expect(vps.ran).toEqual(['pnpm a'])
    vps.release()
    await service.wait(a.id)
    await flush()
    expect(vps.ran).toEqual(['pnpm a', 'pnpm b'])
    vps.release()
    await service.wait(b.id)
    expect(service.get(b.id)?.status).toBe('done')
    expect(service.get(b.id)?.metrics?.peakMemoryBytes).toBe(10)
  })

  it('offloads to the Mac only when enabled, VPS full and command allowed', async () => {
    const { service, mac, vps } = setup({ offload: true })
    service.submit({ command: 'pnpm a', cwd: '/r' })
    service.submit({ command: 'pnpm b', cwd: '/r' })
    service.submit({ command: 'supabase start', cwd: '/r' })
    await flush()
    expect(vps.ran).toEqual(['pnpm a'])
    expect(mac.ran).toEqual(['pnpm b'])
  })

  it('never offloads when the Mac is unreachable', async () => {
    const { service, mac } = setup({ offload: true, macReachable: false })
    service.submit({ command: 'pnpm a', cwd: '/r' })
    service.submit({ command: 'pnpm b', cwd: '/r' })
    await flush()
    expect(mac.ran).toEqual([])
  })

  it('requeues a job on the VPS when the Mac drops mid-run', async () => {
    const { service, mac, vps } = setup({ offload: true, macResults: [lost] })
    service.submit({ command: 'pnpm a', cwd: '/r' })
    const b = service.submit({ command: 'pnpm b', cwd: '/r' })
    await flush()
    mac.release()
    await flush()
    expect(service.get(b.id)?.hostLostCount).toBe(1)
    expect(service.get(b.id)?.hostPref).toBe('vps')
    vps.release()
    await flush()
    expect(vps.ran).toEqual(['pnpm a', 'pnpm b'])
    vps.release()
    await service.wait(b.id)
    expect(service.get(b.id)?.status).toBe('done')
  })

  it('marks nonzero exit as failed and keeps the code', async () => {
    const vps = fake('vps', true, [ok(3)])
    const service = createQueueService({
      execution: DEFAULT_EXECUTION_SETTINGS,
      scheduler: () => DEFAULT_SCHEDULER_SETTINGS,
      executors: { vps: vps.executor, mac: fake('mac', false, []).executor }
    })
    const job = service.submit({ command: 'x', cwd: '/r' })
    await flush()
    vps.release()
    await service.wait(job.id)
    expect(service.get(job.id)).toMatchObject({ status: 'failed', exitCode: 3 })
  })

  it('cancels waiting and running jobs; move reorders waiting ones', async () => {
    const { service, vps } = setup()
    const a = service.submit({ command: 'a', cwd: '/r' })
    const b = service.submit({ command: 'b', cwd: '/r' })
    const c = service.submit({ command: 'c', cwd: '/r' })
    await flush()
    expect(service.move(c.id, 'top')).toBe(true)
    expect(service.cancel(b.id)).toBe(true)
    expect(service.get(b.id)?.status).toBe('cancelled')
    expect(service.cancel(a.id)).toBe(true)
    await flush()
    expect(service.get(a.id)?.status).toBe('cancelled')
    expect(vps.ran).toEqual(['a', 'c'])
  })

  it('counts external vps-heavy jobs against VPS slots', async () => {
    const vps = fake('vps', true, [])
    const service = createQueueService({
      execution: DEFAULT_EXECUTION_SETTINGS,
      scheduler: () => ({ ...DEFAULT_SCHEDULER_SETTINGS, slotsPerHost: { vps: 1, mac: 1 } }),
      executors: { vps: vps.executor, mac: fake('mac', false, []).executor },
      externalRunning: async () => 1
    })
    service.submit({ command: 'a', cwd: '/r' })
    await flush()
    expect(vps.ran).toEqual([])
  })
})

describe('helpers', () => {
  it('sums a process tree from ps', () => {
    const rows = parsePs('1 0 100 1.0\n2 1 200 2.5\n3 2 300 0.5\n9 0 999 9\n')
    expect(treeUsage(rows, 2)).toEqual({ memoryBytes: 500 * 1024, cpu: 3 })
  })

  it('maps vps-heavy jobs and skips moved ones', () => {
    const job = {
      pid: 7,
      slot: 1,
      position: null,
      ordered: false,
      direct: false,
      extra: false,
      queuedAt: 1000,
      startedAt: 2000,
      cwd: '/a/repo',
      command: 'pnpm test',
      memory: 5
    }
    const records = heavyQueueToJobRecords({
      readAt: 0,
      slots: 1,
      controls: false,
      jobs: [
        { ...job, status: 'running' },
        { ...job, pid: 8, status: 'moved' }
      ]
    })
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ jobId: 'vps-heavy:7', status: 'running', memoryBytes: 5 })
    expect(records[0].signature.repo).toBe('repo')
  })

  it('detects a lost Mac by the missing exit mark', () => {
    expect(buildRemoteCommand('/r', "echo 'x'", 'sh')).toContain("cd '/r'")
    expect(parseRemoteOutput('__ORCA_PID__12\r\nhi\r\n__ORCA_EXIT__3\r\n')).toEqual({
      exitCode: 3,
      output: 'hi\n'
    })
    expect(parseRemoteOutput('__ORCA_PID__12\nhi\n').exitCode).toBeNull()
  })

  it('probes Mac reachability with timeout and caches the result', async () => {
    let calls = 0
    const noAlias = createRemoteExecutor(
      { ...DEFAULT_EXECUTION_SETTINGS, macAlias: '' },
      async () => {
        calls += 1
        return { code: 0, stdout: '' }
      }
    )
    expect(await noAlias.isReachable()).toBe(false)
    expect(calls).toBe(0)

    const remote = createRemoteExecutor(
      { ...DEFAULT_EXECUTION_SETTINGS, macAlias: 'mac-mini', macProbeCacheMs: 60_000 },
      async () => {
        calls += 1
        return { code: 0, stdout: '' }
      }
    )
    expect(await remote.isReachable()).toBe(true)
    expect(await remote.isReachable()).toBe(true)
    expect(calls).toBe(1)
  })

  it('parses queue run args after --', () => {
    expect(
      parseQueueRunArgs(['queue', 'run', '--host', 'vps', '--', 'pnpm', 'test'], '/c')
    ).toMatchObject({
      command: 'pnpm test',
      host: 'vps',
      cwd: '/c'
    })
    expect(() => parseQueueRunArgs(['queue', 'run', 'pnpm'], '/c')).toThrow()
  })
})
