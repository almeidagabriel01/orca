import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SCHEDULER_SETTINGS,
  type HostCapacity,
  type JobRecord,
  type SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import { estimateJob, remainingMs } from './job-estimator'
import { planJobs } from './job-planner'
import { pruneHistory, recordRun, type JobHistory } from './job-history'
import { computeSignature, normalizeCommand } from './job-signature'

const S: SchedulerSettings = {
  ...DEFAULT_SCHEDULER_SETTINGS,
  offloadEnabled: true
}
const GB = 1024 ** 3
const caps = (over: Partial<HostCapacity> = {}): HostCapacity[] => [
  {
    host: 'vps',
    reachable: true,
    slots: 1,
    freeMemoryBytes: 16 * GB,
    cpuLoad: 0,
    ...over
  },
  {
    host: 'mac',
    reachable: true,
    slots: 1,
    freeMemoryBytes: 16 * GB,
    cpuLoad: 0
  }
]
let n = 0
const job = (command: string, over: Partial<JobRecord> = {}): JobRecord => ({
  jobId: `j${++n}`,
  signature: computeSignature(command, '/w/workspaces/repo/b'),
  command,
  cwd: '/w/workspaces/repo/b',
  status: 'waiting',
  queuedAtMs: 0,
  startedAtMs: null,
  priority: 0,
  exclusiveGroup: null,
  host: 'vps',
  memoryBytes: null,
  ...over
})

describe('o freio e o piso automático', () => {
  const auto = { ...S, autoConcurrency: true, concurrencyFloor: { vps: 3, mac: 1 } }
  const known = { durationMs: 60_000, memoryBytes: GB, cpu: 1, samples: 5 }
  // null: sem estimativa do dono (undefined cairia no padrão)
  const three = (estimate: JobRecord['estimate'] | null = known) =>
    ['a', 'b', 'c'].map((c) =>
      job(`pnpm test ${c}`, { pinnedHost: 'vps', estimate: estimate ?? undefined })
    )

  it('freio causado pela fila (piso 0): ninguém entra, nem pelo piso automático', () => {
    const plan = planJobs(three(), caps({ brakeRoom: 0 }), {}, auto, 1000)
    expect(plan.every((e) => e.etaStartMs > 1000)).toBe(true)
    expect(plan[0]!.reason).toContain('freio ativo')
  })

  it('carga de fora (piso 1): entra só 1 job, o resto espera', () => {
    const plan = planJobs(three(), caps({ brakeRoom: 1 }), {}, auto, 1000)
    expect(plan.filter((e) => e.etaStartMs <= 1000)).toHaveLength(1)
    expect(plan.filter((e) => e.etaStartMs > 1000)).toHaveLength(2)
  })

  it('carga de fora (piso 1): sem histórico confiável ninguém entra pelo piso da VPS', () => {
    // O freio é da VPS: o Mac continua podendo receber o job.
    const onVps = (estimate: JobRecord['estimate'] | null) =>
      planJobs(three(estimate), caps({ brakeRoom: 1 }), {}, auto, 1000).filter(
        (e) => e.host === 'vps'
      )
    expect(onVps(null).every((e) => e.etaStartMs > 1000)).toBe(true)
    expect(onVps({ ...known, samples: 1 }).every((e) => e.etaStartMs > 1000)).toBe(true)
    expect(onVps(known).filter((e) => e.etaStartMs <= 1000)).toHaveLength(1)
    expect(planJobs(three(null), caps(), {}, auto, 1000)[0]!.etaStartMs).toBe(1000)
  })

  it('carga de fora (piso 1): o job que não cabe na memória não entra', () => {
    const big = job('pnpm build', { pinnedHost: 'vps', memoryBytes: null })
    // 3 execuções: histórico confiável; quem barra é a memória
    let history = {}
    for (let i = 0; i < 3; i++) {
      history = recordRun(
        history,
        {
          key: big.signature.key,
          kind: 'pnpm',
          durationMs: 10_000,
          peakMemoryBytes: 32 * GB,
          cpu: 1,
          nowMs: 0
        },
        S
      )
    }
    const small = planJobs(
      [big],
      caps({ brakeRoom: 1, freeMemoryBytes: 64 * GB }),
      history,
      auto,
      1000
    )
    expect(small[0]!.etaStartMs).toBe(1000)
    const [entry] = planJobs([big], caps({ brakeRoom: 1 }), history, auto, 1000)
    expect(entry!.etaStartMs).toBeGreaterThan(1000)
    const [free] = planJobs([big], caps(), history, auto, 1000)
    expect(free!.etaStartMs).toBe(1000)
  })
})

describe('assinatura', () => {
  it('agrupa arquivos e branches sem juntar scripts diferentes', () => {
    expect(normalizeCommand('pnpm test a.ts b.ts --branch feature/x')).toBe('pnpm test <files>')
    expect(normalizeCommand('bash scripts/a/run.sh')).not.toBe(
      normalizeCommand('bash scripts/b/run.sh')
    )
  })

  it('normaliza pids, caminhos, hashes e flags voláteis', () => {
    const a = normalizeCommand(
      '/usr/bin/pnpm test --port 3000 /home/x/proj/file.ts abcdef1234 --pid=99'
    )
    const b = normalizeCommand('pnpm test --port 4000 /other/proj/file.ts 1234abcdef --pid=7')
    expect(a).toBe(b)
    expect(computeSignature('pnpm test', '/h/workspaces/orca-ref/diatom').key).toBe(
      'orca-ref::pnpm test'
    )
  })
})

describe('histórico e estimador', () => {
  it('sem histórico usa padrão do tipo com confiança baixa; com histórico sobe', () => {
    const j = job('pnpm test')
    expect(estimateJob(j, {}, S)).toMatchObject({
      confidence: 'low',
      source: 'kind-default',
      totalMs: 180_000
    })
    let h: JobHistory = {}
    for (let i = 0; i < 8; i++) {
      h = recordRun(
        h,
        {
          key: j.signature.key,
          kind: 'pnpm',
          durationMs: 10_000,
          peakMemoryBytes: GB,
          cpu: 1,
          nowMs: 1000 + i
        },
        S
      )
    }
    expect(estimateJob(j, h, S)).toMatchObject({
      confidence: 'high',
      source: 'history',
      totalMs: 10_000,
      memoryBytes: GB
    })
  })
  it('usa a cauda de duração, descarta um pico isolado e preserva evidência de OOM', () => {
    const j = job('pnpm test')
    let history: JobHistory = {}
    const run = {
      key: j.signature.key,
      kind: 'pnpm',
      durationMs: 10000,
      peakMemoryBytes: GB,
      cpu: 1,
      nowMs: 1000
    }
    for (let i = 0; i < 10; i++) {
      history = recordRun(
        history,
        { ...run, durationMs: i < 8 ? 10000 : 80000, peakMemoryBytes: i === 0 ? 8 * GB : GB },
        S
      )
    }
    expect(estimateJob(j, history, S)).toMatchObject({
      totalMs: 80000,
      p50Ms: 10000,
      p90Ms: 80000,
      memoryBytes: GB
    })
    // Como `tune.tailRx` do script: só o comando que casa usa a cauda.
    expect(estimateJob(j, history, { ...S, estimateTailRx: 'test' }).totalMs).toBe(80000)
    expect(
      estimateJob(j, history, { ...S, estimateTailRx: 'playwright|e2e' }).totalMs
    ).toBeLessThan(80000)
    history = recordRun(
      history,
      { ...run, ok: false, failureCause: 'out-of-memory', peakMemoryBytes: 3 * GB },
      S
    )
    expect(estimateJob(j, history, S).memoryBytes).toBe(3 * GB)
  })

  it('tempo restante tem piso e, passada a estimativa, conta outro tanto do que passou', () => {
    expect(remainingMs(10_000, 0, 9_000, S)).toBe(S.minRemainingMs)
    expect(remainingMs(10_000, 0, 60_000, S)).toBe(50_000)
  })
  it('expira e limita tamanho', () => {
    const e = {
      key: 'k',
      kind: 'x',
      durationsMs: [1],
      emaMs: 1,
      peakMemoryBytes: 0,
      meanCpu: 0,
      lastSeenMs: 0
    }
    const day = 86_400_000
    expect(pruneHistory({ k: e }, (S.historyExpireDays + 1) * day, S)).toEqual({})
    const many: JobHistory = {}
    for (let i = 0; i < 5; i++) {
      many[`k${i}`] = { ...e, key: `k${i}`, lastSeenMs: i }
    }
    expect(Object.keys(pruneHistory(many, 10, { ...S, historyMaxEntries: 2 }))).toEqual([
      'k4',
      'k3'
    ])
  })
})

describe('planejador', () => {
  it('menor estimativa primeiro; envelhecimento evita starvation', () => {
    const long = job('xcodebuild build', { queuedAtMs: 0 })
    const short = job('tsc -p .', { queuedAtMs: 19_900_000 })
    const noOffload = { ...S, offloadEnabled: false }
    const young = planJobs([long, { ...short, queuedAtMs: 0 }], caps(), {}, noOffload, 1000)
    expect(young.find((p) => p.jobId === short.jobId)!.position).toBeLessThan(
      young.find((p) => p.jobId === long.jobId)!.position
    )
    // Depois de muito tempo esperando, o longo passa na frente.
    const old = planJobs([long, short], caps(), {}, noOffload, 20_000_000)
    expect(old.find((p) => p.jobId === long.jobId)!.position).toBe(0)
  })
  it('só usa o Mac se habilitado, alcançável e elegível; pinned fica na VPS', () => {
    const running = job('pnpm build', {
      status: 'running',
      startedAtMs: 0,
      host: 'vps'
    })
    const w = job('pnpm lint')
    const pin = job('pnpm release')
    const plan = planJobs([running, w, pin], caps(), {}, S, 1000)
    expect(plan.find((p) => p.jobId === w.jobId)!.host).toBe('mac')
    expect(plan.find((p) => p.jobId === pin.jobId)!.host).toBe('vps')
    expect(
      planJobs([running, w], caps(), {}, { ...S, offloadEnabled: false }, 1000).find(
        (p) => p.jobId === w.jobId
      )!.host
    ).toBe('vps')
    const down = caps()
    down[1]!.reachable = false
    expect(planJobs([running, w], down, {}, S, 1000).find((p) => p.jobId === w.jobId)!.host).toBe(
      'vps'
    )
  })
  it('VPS cheia e Mac livre: vai ao Mac só quando termina antes por lá', () => {
    const running = (startedAtMs: number) =>
      job('npm run cobertura', {
        status: 'running',
        startedAtMs,
        host: 'vps',
        estimate: { durationMs: 60_000, memoryBytes: GB, cpu: 1, samples: 5 }
      })
    const known = { durationMs: 600_000, memoryBytes: GB, cpu: 1, samples: 5, macSetupMs: 60_000 }
    const w = job('bash /tmp/claude-1002/x.sh', { estimate: known, macVetted: true })
    const at = 10_000_000
    const hostAt = (r: JobRecord, settings: SchedulerSettings = S) =>
      planJobs([r, w], caps(), {}, settings, at).find((p) => p.jobId === w.jobId)!.host
    // O rodando passou muito da estimativa: o restante dele conta outro tanto, não um piso de segundos.
    expect(hostAt(running(0))).toBe('mac')
    // A VPS libera em 10 s: o preparo do Mac (60 s) faz ele terminar depois.
    expect(hostAt(running(at - 50_000))).toBe('vps')
    // VPS lenta (fator do freio): a mesma conta passa a favor do Mac.
    expect(hostAt(running(at - 50_000), { ...S, vpsSlowFactor: 2 })).toBe('mac')
    // Sem a conferência do script, comando fora da heurística do Mac fica na VPS.
    const plain = job('bash /tmp/claude-1002/x.sh', { estimate: known })
    expect(
      planJobs([running(0), plain], caps(), {}, S, at).find((p) => p.jobId === plain.jobId)!.host
    ).toBe('vps')
  })
  it('grupo exclusivo serializa e memória limita admissão', () => {
    const a = job('supabase start'),
      b = job('supabase db reset')
    const c2 = caps({ slots: 4 })
    const grouped = {
      ...S,
      offloadEnabled: false,
      exclusiveGroupRules: [{ pattern: 'supabase', group: 'supabase-local' }]
    }
    const p = planJobs([a, b], c2, {}, grouped, 0)
    expect(p[1]!.etaStartMs).toBe(p[0]!.etaEndMs)
    const x = job('tsc a'),
      y = job('tsc b')
    const tight = caps({ slots: 4, freeMemoryBytes: 5 * GB }) // reserva 2GB, jobs de 2GB: só 1 por vez
    const q = planJobs([x, y], tight, {}, { ...S, offloadEnabled: false }, 0)
    expect(q[1]!.etaStartMs).toBe(q[0]!.etaEndMs)
  })
})

describe('aprendizado do Mac', () => {
  it('explora só com a VPS cheia; depois dos sucessos confia', () => {
    const running = job('pnpm build', { status: 'running', startedAtMs: 0 })
    const w = job('pnpm test')
    const hostOf = (jobs: JobRecord[], h: JobHistory) =>
      planJobs(jobs, caps(), h, S, 1000).find((p) => p.jobId === w.jobId)!
    expect(hostOf([w], {}).host).toBe('vps')
    expect(hostOf([running, w], {})).toMatchObject({
      host: 'mac',
      hostDecision: { source: 'exploration' }
    })
    let h: JobHistory = {}
    for (let i = 0; i < 2; i++) {
      h = recordRun(
        h,
        {
          key: w.signature.key,
          kind: 'pnpm',
          host: 'mac',
          durationMs: 1000,
          peakMemoryBytes: GB,
          cpu: 1,
          nowMs: 500
        },
        S
      )
    }
    expect(hostOf([running, w], h).hostDecision).toMatchObject({
      source: 'learned',
      macSuccesses: 2
    })
  })
})
