import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_SCHEDULER_SETTINGS as S,
  type HostCapacity,
  type JobRecord
} from '../../shared/job-scheduler/job-scheduler-types'
import { noteFinishedRun, stepConcurrency } from './job-concurrency'
import { createJobHistoryStore } from './job-history-store'
import { planJobs } from './job-planner'
import { computeSignature } from './job-signature'

const GB = 1024 ** 3
const CWD = '/w/workspaces/repo/b'
const cap = (over: Partial<HostCapacity> = {}): HostCapacity => ({
  host: 'vps',
  reachable: true,
  slots: 2,
  freeMemoryBytes: 16 * GB,
  cpuLoad: 0.2,
  ...over
})
let n = 0
const job = (command: string, over: Partial<JobRecord> = {}): JobRecord => ({
  jobId: `j${++n}`,
  signature: computeSignature(command, CWD),
  command,
  cwd: CWD,
  status: 'waiting',
  queuedAtMs: 0,
  startedAtMs: null,
  priority: 0,
  exclusiveGroup: null,
  host: 'vps',
  memoryBytes: null,
  ...over
})

const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))
const tempDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'jobq-'))
  dirs.push(d)
  return d
}

describe('máximo dinâmico', () => {
  const busy = [job('a', { status: 'running' }), job('b', { status: 'running' }), job('c')]
  it('sobe um por intervalo e desce rápido', () => {
    let st = stepConcurrency({}, cap(), busy, {}, S, 100_000)
    expect(st.vps!.limit).toBe(3)
    st = stepConcurrency(st, cap(), [...busy, job('d', { status: 'running' })], {}, S, 101_000)
    expect(st.vps!.limit).toBe(3)
    st = stepConcurrency(st, cap({ freeMemoryBytes: GB }), busy, {}, S, 120_000)
    expect(st.vps!.limit).toBe(1)
  })
  it('morte por memória corta pela metade e segura a subida; lentidão desce', () => {
    const base = { vps: { limit: 6, changedMs: 0, holdUntilMs: 0, slowdown: 1 } }
    const oom = noteFinishedRun(base, 'vps', { outOfMemory: true, slowdown: null }, S, 1000)
    expect(oom.vps).toMatchObject({ limit: 3, holdUntilMs: 1000 + S.concurrencyOomCooldownMs })
    const slow = noteFinishedRun(base, 'vps', { outOfMemory: false, slowdown: 4 }, S, 1000)
    expect(slow.vps!.limit).toBe(5)
  })
  it('manual manda quando o automático está desligado', () => {
    const jobs = [job('a'), job('b')]
    const startsNow = (auto: boolean) =>
      planJobs(jobs, [cap()], {}, { ...S, autoConcurrency: auto }, 0, { vps: 1 }).filter(
        (e) => e.etaStartMs === 0
      ).length
    expect(startsNow(true)).toBe(1)
    expect(startsNow(false)).toBe(2)
  })
})

describe('prioridade', () => {
  it('release passa na frente e diz por quê; espera longa vence qualquer bônus', () => {
    const a = job('pnpm test')
    const b = job('pnpm run release')
    const one = [cap({ slots: 1 })]
    const first = planJobs([a, b], one, {}, S, 0)[0]!
    expect(first.jobId).toBe(b.jobId)
    expect(first.reason).toContain('release/deploy')
    const old = job('pnpm test')
    const fresh = job('pnpm run release', { queuedAtMs: S.maxWaitMs })
    expect(planJobs([fresh, old], one, {}, S, S.maxWaitMs)[0]!.jobId).toBe(old.jobId)
  })
  it('pequenos preenchem a folga sem mover a reserva do grande', () => {
    const running = job('x', { status: 'running', startedAtMs: 0, memoryBytes: 8 * GB })
    const big = job('big', { priority: 10 })
    const history = {
      [big.signature.key]: {
        key: big.signature.key,
        kind: 'big',
        durationsMs: Array(8).fill(600_000),
        emaMs: 600_000,
        peakMemoryBytes: 10 * GB,
        meanCpu: 1,
        lastSeenMs: 0
      }
    }
    const caps = [cap({ slots: 8, freeMemoryBytes: 6 * GB })]
    const alone = planJobs([running, big], caps, history, S, 0)
    const reserved = alone.find((e) => e.jobId === big.jobId)!.etaStartMs
    const small = [job('s1'), job('s2'), job('s3')]
    const plan = planJobs([running, big, ...small], caps, history, S, 0)
    expect(plan.find((e) => e.jobId === big.jobId)!.etaStartMs).toBe(reserved)
  })
})

describe('jobs do vps-heavy', () => {
  it('não deixam o job nativo esperando para sempre', () => {
    const external = Array.from({ length: 4 }, (_, i) =>
      job('blender', { jobId: `vps-heavy:${i}`, status: i < 2 ? 'running' : 'waiting' })
    )
    const native = job('pnpm test')
    const plan = planJobs([...external, native], [cap()], {}, S, 0, { vps: 2 })
    expect(plan.find((e) => e.jobId === native.jobId)!.etaStartMs).toBe(0)
  })
})

describe('carga inicial e aprendizado', () => {
  const row = (k: string, rc = 0) =>
    JSON.stringify({ t: 1000, k, proj: 'repo', memMB: 500, cpu: 1, durationS: 42, rc })
  it('importa uma vez, sem segredos, e a chave casa com o comando vivo', async () => {
    const dir = tempDir()
    const seedHistoryPath = join(dir, 'seed.jsonl')
    writeFileSync(
      seedHistoryPath,
      [row('pnpm test'), row('deploy API_TOKEN=abc123 --password hunter2'), 'lixo'].join('\n')
    )
    const make = () =>
      createJobHistoryStore({
        storageDir: () => join(dir, 'out'),
        getSettings: () => ({ ...S, seedHistoryPath }),
        now: () => 2_000_000
      })
    const a = make()
    const h = await a.load()
    expect(h[computeSignature('pnpm test', CWD).key]!.durationsMs).toEqual([42_000])
    expect(JSON.stringify(h)).not.toMatch(/abc123|hunter2/)
    await a.flush()
    writeFileSync(seedHistoryPath, row('outro'))
    expect(Object.keys(await make().load())).toHaveLength(2)
  })
  it('reordenar ensina e o exit 143 com memória apertada conta como falta de memória', async () => {
    const dir = tempDir()
    const store = createJobHistoryStore({
      storageDir: () => dir,
      getSettings: () => ({ ...S, seedHistoryPath: '' }),
      freeMemory: () => GB
    })
    // ast-grep-ignore: test-no-wall-clock -- the history store under test stamps entries with the real clock
    const slow = job('vitest e2e', { queuedAtMs: Date.now() })
    // ast-grep-ignore: test-no-wall-clock -- the history store under test stamps entries with the real clock
    const other = job('vitest unit', { queuedAtMs: Date.now() })
    await store.feedback(slow.command, CWD, 'run-now')
    // ast-grep-ignore: test-no-wall-clock -- the history store under test stamps entries with the real clock
    const plan = planJobs([other, slow], [cap({ slots: 1 })], store.get(), S, Date.now())
    expect(plan[0]!.reason).toContain('você costuma adiantar')
    await store.record({
      command: 'pnpm build',
      cwd: CWD,
      host: 'vps',
      ok: false,
      exitCode: 143,
      durationMs: 1,
      peakMemoryBytes: 4 * GB,
      cpu: 1
    })
    expect(store.get()[computeSignature('pnpm build', CWD).key]!.peakMemoryBytes).toBe(4 * GB)
    expect(store.tune([cap()], []).vps).toBe(1)
    await store.flush()
  })

  it('parar um job (143) com memória sobrando não prende o máximo no piso', async () => {
    const dir = tempDir()
    const store = createJobHistoryStore({
      storageDir: () => dir,
      getSettings: () => ({ ...S, seedHistoryPath: '' }),
      freeMemory: () => 12 * GB
    })
    const running = [job('a', { status: 'running' }), job('b', { status: 'running' })]
    await store.load()
    const before = store.tune([cap()], [...running, job('c')]).vps
    await store.record({
      command: 'pnpm build',
      cwd: CWD,
      host: 'vps',
      ok: false,
      exitCode: 143,
      durationMs: 1,
      peakMemoryBytes: GB,
      cpu: 1
    })
    expect(store.tune([cap()], running).vps).toBe(before)
    await store.flush()
  })
})

describe('prioridade e topo da fila', () => {
  const running = () => job('x', { status: 'running', startedAtMs: 0, memoryBytes: 12 * GB })
  const starts = (urgent: Partial<JobRecord>) => {
    const big = job('big', {
      ...urgent,
      estimate: { durationMs: 60_000, memoryBytes: 8 * GB, cpu: 1, samples: 5 }
    })
    const small = job('small', {
      queuedAtMs: 1,
      estimate: { durationMs: 1000, memoryBytes: GB, cpu: 1, samples: 5 }
    })
    const plan = planJobs(
      [running(), small, big],
      [cap({ slots: 5, freeMemoryBytes: 6 * GB })],
      {},
      S,
      10_000
    )
    return plan.find((e) => e.jobId === small.jobId)!.etaStartMs > 10_000
  }
  it('comum não passa à frente de prioridade nem de quem foi posto no topo', () => {
    expect(starts({ priority: 100, manualRank: 0 })).toBe(true)
    expect(starts({ manualRank: 0 })).toBe(true)
  })
})
