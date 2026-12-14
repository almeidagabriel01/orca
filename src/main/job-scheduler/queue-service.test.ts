import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SCHEDULER_SETTINGS,
  type HostCapacity,
  type HostId,
  type JobRecord,
  type SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import { createJobHistoryStore } from './job-history-store'
import type { ExecOutcome, Executor } from './executor-types'
import { createQueueService, type HistoryStore } from './queue-service'
import { parsePs, treeUsage, withFootprints } from './process-metrics'
import { parseTopFootprints } from '../memory/darwin-process-footprint'
import { heavyQueueToJobRecords } from './vps-heavy-adapter'
import { buildRemoteCommand, createRemoteExecutor, parseRemoteOutput } from './remote-executor'
import { classifyFailure, isEnvironmentFailure } from './failure-classifier'
import { getQueueOffloadEnabled, setQueueOffloadEnabled } from './queue-instance'
import { parseQueueRunArgs } from '../../cli/queue/queue'
import { parseArgs, validateCommandAndFlags } from '../../cli/arguments/args'
import { QUEUE_COMMAND_SPECS } from '../../cli/specs/queue'
import { computeSignature } from './job-signature'
import { recordRun, type JobHistory } from './job-history'

const ok = (
  code = 0,
  durationMs = 5,
  peakMemoryBytes = 10,
  meanCpu = 1,
  outputTail = 'out'
): ExecOutcome => ({
  kind: 'exited',
  exitCode: code,
  signal: null,
  durationMs,
  outputTail,
  peakMemoryBytes,
  peakCpu: meanCpu,
  meanCpu
})

const lost: ExecOutcome = {
  kind: 'host-lost',
  reason: 'ssh caiu',
  durationMs: 1,
  outputTail: '',
  peakMemoryBytes: 0,
  peakCpu: 0,
  meanCpu: 0
}

function fake(host: HostId, reachable: boolean, results: ExecOutcome[]) {
  const ran: string[] = []
  const gates: (() => void)[] = []
  const state = { reachable }
  const executor: Executor = {
    host,
    isReachable: async () => state.reachable,
    run: async (req, signal) => {
      ran.push(req.command)
      await new Promise<void>((resolve) => {
        gates.push(resolve)
        signal.addEventListener('abort', () => resolve())
      })
      return signal.aborted ? { ...ok(), kind: 'cancelled' } : (results.shift() ?? ok())
    }
  }
  return { executor, ran, state, release: () => gates.shift()?.() }
}

// A fila carrega o histórico do disco e replaneja sozinha: espera a condição, não um tempo fixo (sob carga demora).
const until = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 5 })

const generousCapacity = (
  host: HostId,
  reachable: boolean,
  settings: SchedulerSettings
): HostCapacity => ({
  host,
  reachable,
  slots: settings.slotsPerHost[host],
  freeMemoryBytes: 64 * 1024 ** 3,
  cpuLoad: 0.1
})

function setup(
  opts: {
    macReachable?: boolean
    offload?: boolean
    vpsResults?: ExecOutcome[]
    macResults?: ExecOutcome[]
    settings?: Partial<SchedulerSettings>
    externalJobs?: () => Promise<JobRecord[]>
    history?: HistoryStore
    now?: () => number
  } = {}
) {
  let currentSettings: SchedulerSettings = {
    ...DEFAULT_SCHEDULER_SETTINGS,
    offloadEnabled: opts.offload ?? false,
    slotsPerHost: { vps: 1, mac: 1 },
    offloadRules: { allow: ['^pnpm\\b'], deny: [] },
    autoConcurrency: false,
    seedHistoryPath: '',
    ...opts.settings
  }
  const vps = fake('vps', true, opts.vpsResults ?? [])
  const mac = fake('mac', opts.macReachable ?? true, opts.macResults ?? [])
  const finished: string[] = []
  const service = createQueueService({
    scheduler: () => currentSettings,
    executors: { vps: vps.executor, mac: mac.executor },
    hostCapacity: generousCapacity,
    externalJobs: opts.externalJobs,
    history:
      opts.history ??
      createJobHistoryStore({
        storageDir: () => mkdtempSync(join(tmpdir(), 'queue-')),
        getSettings: () => currentSettings,
        now: opts.now
      }),
    now: opts.now,
    onFinished: (job) => finished.push(job.id)
  })
  return {
    service,
    vps,
    mac,
    finished,
    setSettings: (patch: Partial<SchedulerSettings>) => {
      currentSettings = { ...currentSettings, ...patch }
    }
  }
}

describe('queue service integration', () => {
  it('runs one at a time on the VPS and the next starts after', async () => {
    const { service, vps } = setup()
    const a = service.submit({ command: 'pnpm a', cwd: '/r' })
    const b = service.submit({ command: 'pnpm b', cwd: '/r' })
    await until(() => expect(vps.ran).toEqual(['pnpm a']))
    // A fila já olhou de novo: o segundo continua esperando.
    await service.pump()
    expect(vps.ran).toEqual(['pnpm a'])
    vps.release()
    await service.wait(a.id)
    await until(() => expect(vps.ran).toEqual(['pnpm a', 'pnpm b']))
    vps.release()
    await service.wait(b.id)
    expect(service.get(b.id)?.status).toBe('done')
    expect(service.get(b.id)?.metrics?.peakMemoryBytes).toBe(10)
  })

  it('offloads to the Mac only when enabled, VPS full and command allowed by editable rules', async () => {
    const { service, mac, vps, setSettings } = setup({ offload: true })
    service.submit({ command: 'pnpm a', cwd: '/r' })
    service.submit({ command: 'pnpm b', cwd: '/r' })
    service.submit({ command: 'supabase start', cwd: '/r' })
    await until(() => expect(mac.ran).toEqual(['pnpm a']))
    await service.pump()
    // `supabase start` tem estimativa padrão menor (120s < 180s do pnpm) e é fixo na VPS; `pnpm a` vai ao Mac.
    expect(vps.ran).toEqual(['supabase start'])
    expect(mac.ran).toEqual(['pnpm a'])

    // Regra deny editada em tempo de execução impede novos offloads para o comando negado.
    setSettings({ offloadRules: { allow: ['^pnpm\\b'], deny: ['pnpm blocked'] } })
    const blocked = service.submit({ command: 'pnpm blocked', cwd: '/r' })
    const plan = await service.plan()
    const entry = plan.find((e) => e.jobId === blocked.id)
    expect(entry?.host).toBe('vps')
    expect(entry?.reason).toContain('negado nas regras do Mac')
  })

  it('falls back to VPS when the Mac is unreachable, even with host=mac', async () => {
    const { service, mac, vps } = setup({ offload: true, macReachable: false })
    const job = service.submit({ command: 'pnpm b', cwd: '/r', host: 'mac' })
    await until(() => expect(vps.ran).toEqual(['pnpm b']))
    expect(mac.ran).toEqual([])
    vps.release()
    await service.wait(job.id)
    expect(service.get(job.id)?.status).toBe('done')
  })

  it('requeues a job on the VPS when the Mac drops mid-run and never loses it', async () => {
    const { service, mac, vps } = setup({ offload: true, macResults: [lost] })
    service.submit({ command: 'pnpm a', cwd: '/r' })
    const b = service.submit({ command: 'pnpm b', cwd: '/r' })
    await until(() => expect(mac.ran).toEqual(['pnpm b']))
    mac.release()
    await until(() => expect(service.get(b.id)?.hostLostCount).toBe(1))
    expect(service.get(b.id)?.hostPref).toBe('vps')
    // Mesmo com Mac alcançável novamente, o job volta fixado na VPS.
    const planWhileWaiting = await service.plan()
    expect(planWhileWaiting.find((e) => e.jobId === b.id)?.host).toBe('vps')
    vps.release()
    await until(() => expect(vps.ran).toEqual(['pnpm a', 'pnpm b']))
    vps.release()
    await service.wait(b.id)
    expect(service.get(b.id)?.status).toBe('done')
  })

  it('records duration/memory/cpu in persisted history and uses it to order and estimate', async () => {
    let clock = 1_000_000
    let persisted: JobHistory = {}
    const settings: SchedulerSettings = {
      ...DEFAULT_SCHEDULER_SETTINGS,
      slotsPerHost: { vps: 1, mac: 1 },
      confidenceMediumSamples: 2,
      confidenceHighSamples: 4
    }
    // Semeia histórico: `pnpm slow` leva 300s e `pnpm fast` leva 10s.
    const slowSig = computeSignature('pnpm slow', '/r')
    const fastSig = computeSignature('pnpm fast', '/r')
    for (let i = 0; i < 3; i++) {
      persisted = recordRun(
        persisted,
        {
          key: slowSig.key,
          kind: slowSig.kind,
          durationMs: 300_000,
          peakMemoryBytes: 512 * 1024 ** 2,
          cpu: 2,
          nowMs: clock
        },
        settings
      )
      persisted = recordRun(
        persisted,
        {
          key: fastSig.key,
          kind: fastSig.kind,
          durationMs: 10_000,
          peakMemoryBytes: 128 * 1024 ** 2,
          cpu: 1,
          nowMs: clock
        },
        settings
      )
    }
    const recorded: {
      command: string
      durationMs: number
      peakMemoryBytes: number
      cpu: number
    }[] = []
    const historyStore: HistoryStore = {
      tune: () => ({}),
      feedback: async () => {},
      listPinned: () => [],
      releasePinned: async () => false,
      load: async () => persisted,
      get: () => persisted,
      record: async (run) => {
        recorded.push({
          command: run.command,
          durationMs: run.durationMs,
          peakMemoryBytes: run.peakMemoryBytes,
          cpu: run.cpu
        })
        const sig = computeSignature(run.command, run.cwd)
        persisted = recordRun(
          persisted,
          {
            key: sig.key,
            kind: sig.kind,
            durationMs: run.durationMs,
            peakMemoryBytes: run.peakMemoryBytes,
            cpu: run.cpu,
            nowMs: clock
          },
          settings
        )
        return persisted
      }
    }

    const { service, vps } = setup({
      settings,
      history: historyStore,
      vpsResults: [ok(0, 12_000, 200_000_000, 1.5), ok(0, 11_000, 100_000_000, 1.2)],
      now: () => clock
    })
    const blocker = service.submit({ command: 'pnpm blocker', cwd: '/r' })
    await until(() => expect(vps.ran).toEqual(['pnpm blocker']))
    const slow = service.submit({ command: 'pnpm slow', cwd: '/r' })
    const fast = service.submit({ command: 'pnpm fast', cwd: '/r' })
    const plan = await service.plan()
    const fastPlan = plan.find((e) => e.jobId === fast.id)
    const slowPlan = plan.find((e) => e.jobId === slow.id)
    expect(fastPlan?.confidence).toBe('medium')
    expect(fastPlan!.position).toBeLessThan(slowPlan!.position)
    expect(fastPlan!.etaEndMs - fastPlan!.etaStartMs).toBe(10_000)

    vps.release()
    await service.wait(blocker.id)
    // Planejador escolheu `pnpm fast` antes de `pnpm slow`.
    await until(() => expect(vps.ran).toEqual(['pnpm blocker', 'pnpm fast']))
    expect(recorded).toContainEqual({
      command: 'pnpm blocker',
      durationMs: 12_000,
      peakMemoryBytes: 200_000_000,
      cpu: 1.5
    })
  })

  it('marks nonzero exit as failed and keeps the code', async () => {
    const { service, vps } = setup({ vpsResults: [ok(3)] })
    const job = service.submit({ command: 'x', cwd: '/r' })
    await until(() => expect(vps.ran).toEqual(['x']))
    vps.release()
    await service.wait(job.id)
    expect(service.get(job.id)).toMatchObject({ status: 'failed', exitCode: 3 })
  })

  it('reordering and run-now teach the history', async () => {
    const boosts: string[] = []
    const store = createJobHistoryStore({
      storageDir: () => mkdtempSync(join(tmpdir(), 'queue-')),
      getSettings: () => ({ ...DEFAULT_SCHEDULER_SETTINGS, seedHistoryPath: '' })
    })
    const { service, vps } = setup({
      history: {
        ...store,
        feedback: async (command, _cwd, action) => void boosts.push(`${command}:${action}`)
      }
    })
    service.submit({ command: 'a', cwd: '/r' })
    service.submit({ command: 'b', cwd: '/r' })
    const c = service.submit({ command: 'c', cwd: '/r' })
    await until(() => expect(vps.ran).toEqual(['a']))
    service.move(c.id, 'top')
    service.runNow(c.id)
    expect(boosts).toEqual(['c:top', 'c:run-now'])
  })

  it('cancels waiting and running jobs; move reorders waiting ones', async () => {
    const { service, vps } = setup()
    const a = service.submit({ command: 'a', cwd: '/r' })
    const b = service.submit({ command: 'b', cwd: '/r' })
    const c = service.submit({ command: 'c', cwd: '/r' })
    await until(() => expect(vps.ran).toEqual(['a']))
    expect(service.move(c.id, 'top')).toBe(true)
    expect(service.cancel(b.id)).toBe(true)
    expect(service.get(b.id)?.status).toBe('cancelled')
    expect(service.cancel(a.id)).toBe(true)
    await until(() => expect(vps.ran).toEqual(['a', 'c']))
    expect(service.get(a.id)?.status).toBe('cancelled')
  })

  it('includes external vps-heavy jobs in estimation and VPS slot capacity', async () => {
    const nowMs = 5_000_000
    const externalRecord: JobRecord = {
      jobId: 'vps-heavy:77',
      signature: computeSignature('pnpm build', '/r'),
      command: 'pnpm build',
      cwd: '/r',
      status: 'running',
      queuedAtMs: nowMs - 10_000,
      startedAtMs: nowMs - 10_000,
      priority: 0,
      exclusiveGroup: null,
      host: 'vps',
      memoryBytes: 1024 ** 3
    }
    const { service, vps } = setup({
      externalJobs: async () => [externalRecord],
      now: () => nowMs
    })
    const job = service.submit({ command: 'pnpm test', cwd: '/r' })
    // Um plano inteiro depois do pedido.
    await service.pump()
    // A vaga única da VPS está ocupada pelo job externo do vps-heavy.
    expect(vps.ran).toEqual([])
    const plan = await service.plan()
    const extEntry = plan.find((e) => e.jobId === 'vps-heavy:77')
    const nativeEntry = plan.find((e) => e.jobId === job.id)
    expect(extEntry).toMatchObject({ host: 'vps', position: 0, reason: 'rodando' })
    expect(nativeEntry!.etaStartMs).toBe(extEntry!.etaEndMs)
  })

  it('retries on VPS automatically when Mac fails with an environment cause, and records per-host cause', async () => {
    const recorded: { host: HostId; ok: boolean; failureCause?: string }[] = []
    const historyStore: HistoryStore = {
      tune: () => ({}),
      feedback: async () => {},
      listPinned: () => [],
      releasePinned: async () => false,
      load: async () => ({}),
      get: () => ({}),
      record: async (run) => {
        recorded.push({ host: run.host, ok: run.ok, failureCause: run.failureCause })
        return {}
      }
    }
    const { service, mac, vps } = setup({
      offload: true,
      history: historyStore,
      macResults: [ok(127, 5, 10, 1, 'sh: docker: command not found')],
      vpsResults: [ok(0), ok(0)]
    })
    service.submit({ command: 'pnpm a', cwd: '/r' })
    const b = service.submit({ command: 'pnpm b', cwd: '/r' })
    await until(() => expect(mac.ran).toEqual(['pnpm b']))
    mac.release()
    await until(() => expect(service.get(b.id)?.hostLostCount).toBe(1))
    // Falha de ambiente no Mac não finaliza o job: volta para a fila fixo na VPS.
    expect(service.get(b.id)?.status).toBe('waiting')
    expect(service.get(b.id)?.hostPref).toBe('vps')
    expect(recorded).toEqual([{ host: 'mac', ok: false, failureCause: 'missing-tool' }])

    vps.release()
    await until(() => expect(vps.ran).toEqual(['pnpm a', 'pnpm b']))
    vps.release()
    await service.wait(b.id)
    expect(service.get(b.id)?.status).toBe('done')
    expect(recorded).toContainEqual({ host: 'vps', ok: true, failureCause: undefined })
  })

  it('lists and releases pinned signatures after Mac environment failures', async () => {
    const { service, mac, vps } = setup({
      offload: true,
      macResults: [ok(127, 5, 10, 1, 'sh: docker: command not found')],
      vpsResults: [ok(0), ok(0)]
    })
    service.submit({ command: 'pnpm a', cwd: '/r' })
    const b = service.submit({ command: 'pnpm b', cwd: '/r' })
    await until(() => expect(mac.ran).toEqual(['pnpm b']))
    mac.release()
    await until(() => expect(service.get(b.id)?.hostLostCount).toBe(1))
    const pinned = await service.listPinned()
    expect(pinned).toHaveLength(1)
    expect(pinned[0]).toMatchObject({ signature: 'r::pnpm b', reason: 'missing-tool' })
    expect(await service.releasePinned('r::pnpm b')).toBe(true)
    expect(await service.listPinned()).toEqual([])
    vps.release()
    await until(() => expect(vps.ran).toEqual(['pnpm a', 'pnpm b']))
    vps.release()
    await service.wait(b.id)
  })

  it('does not retry on VPS when Mac fails with a code error', async () => {
    const recorded: { host: HostId; ok: boolean; failureCause?: string }[] = []
    const historyStore: HistoryStore = {
      tune: () => ({}),
      feedback: async () => {},
      listPinned: () => [],
      releasePinned: async () => false,
      load: async () => ({}),
      get: () => ({}),
      record: async (run) => {
        recorded.push({ host: run.host, ok: run.ok, failureCause: run.failureCause })
        return {}
      }
    }
    const { service, mac, vps } = setup({
      offload: true,
      history: historyStore,
      macResults: [ok(1, 5, 10, 1, 'AssertionError: expected 1 to be 2')]
    })
    service.submit({ command: 'pnpm a', cwd: '/r' })
    const b = service.submit({ command: 'pnpm b', cwd: '/r' })
    await until(() => expect(mac.ran).toEqual(['pnpm b']))
    mac.release()
    await service.wait(b.id)
    expect(service.get(b.id)).toMatchObject({ status: 'failed', exitCode: 1 })
    expect(recorded).toEqual([{ host: 'mac', ok: false, failureCause: 'code-error' }])
    expect(vps.ran).toEqual(['pnpm a'])
  })
})

describe('helpers', () => {
  it('classifies failure causes and separates environment vs code errors', () => {
    expect(classifyFailure(127, 'zsh: command not found: xcodebuild')).toBe('missing-tool')
    expect(classifyFailure(1, 'Error: connect ECONNREFUSED 127.0.0.1:54322')).toBe('local-service')
    expect(classifyFailure(1, 'cd: /missing/dir: No such file or directory')).toBe('missing-path')
    expect(classifyFailure(1, 'bad CPU type in executable')).toBe('host-env')
    expect(classifyFailure(124, 'command timed out')).toBe('timeout')
    expect(classifyFailure(1, 'FAIL src/foo.test.ts: expected true')).toBe('code-error')
    expect(isEnvironmentFailure('missing-tool')).toBe(true)
    expect(isEnvironmentFailure('local-service')).toBe(true)
    expect(isEnvironmentFailure('code-error')).toBe(false)
    expect(isEnvironmentFailure('timeout')).toBe(false)
  })

  it('reads and updates offload toggle via store settings', () => {
    let saved: { jobScheduler?: Partial<SchedulerSettings> } = {}
    const store = {
      getProfileStorageDirectory: () => mkdtempSync(join(tmpdir(), 'queue-')),
      getSettings: () => saved,
      updateSettings: (patch: Record<string, unknown>) => {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the test patch only carries jobScheduler.
        saved = { ...saved, ...(patch as typeof saved) }
      }
    }
    expect(getQueueOffloadEnabled(store)).toBe(false)
    expect(setQueueOffloadEnabled(true, store)).toBe(true)
    expect(getQueueOffloadEnabled(store)).toBe(true)
    expect(setQueueOffloadEnabled(false, store)).toBe(false)
    expect(getQueueOffloadEnabled(store)).toBe(false)
  })
  it('sums a process tree from ps', () => {
    const rows = parsePs('1 0 100 1.0\n2 1 200 2.5\n3 2 300 0.5\n9 0 999 9\n')
    expect(treeUsage(rows, 2)).toEqual({ memoryBytes: 500 * 1024, cpu: 3 })
  })

  it('no Mac, a árvore usa o phys_footprint do top, não o RSS (emulador: 0,5 GB de RSS, 12 GB reais)', () => {
    const out =
      '1 0 100 1.0\n2 1 524288 2.5\n3 2 300 0.5\nProcesses: 608 total\nLoad Avg: 1.71, 1.80, 1.85\nPID    MEM\n2      12G\n3      1024K\n'
    const rows = withFootprints(parsePs(out), parseTopFootprints(out))
    expect(treeUsage(rows, 2).memoryBytes).toBe(12 * 1024 ** 3 + 1024 * 1024)
    expect(treeUsage(parsePs(out), 2).memoryBytes).toBe((524288 + 300) * 1024)
  })

  it('maps vps-heavy jobs with normalized signatures and skips moved ones', () => {
    const job = {
      pid: 7,
      slot: 1,
      position: null,
      ordered: false,
      direct: false,
      extra: false,
      queuedAt: 1000,
      startedAt: 2000,
      cwd: '/home/u/workspaces/orca-ref/puffin',
      command: 'pnpm test --port 3000',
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
    expect(records[0].signature.repo).toBe('orca-ref')
    expect(records[0].signature.normalizedCommand).toBe('pnpm test')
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
      () => ({ ...DEFAULT_SCHEDULER_SETTINGS, macAlias: '' }),
      async () => {
        calls += 1
        return { code: 0, stdout: '' }
      }
    )
    expect(await noAlias.isReachable()).toBe(false)
    expect(calls).toBe(0)

    const remote = createRemoteExecutor(
      () => ({ ...DEFAULT_SCHEDULER_SETTINGS, macAlias: 'mac-mini', macProbeCacheMs: 60_000 }),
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
    const argv = ['queue', 'run', '--cwd', '/x', '--', 'pnpm', '--version']
    const parsed = parseArgs(argv, [['queue', 'run']], QUEUE_COMMAND_SPECS)
    expect([...parsed.flags]).toEqual([['cwd', '/x']])
    expect(() => validateCommandAndFlags(QUEUE_COMMAND_SPECS, parsed)).not.toThrow()
  })
})
