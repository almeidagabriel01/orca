import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_SCHEDULER_SETTINGS,
  type HostCapacity
} from '../../shared/job-scheduler/job-scheduler-types'
import { resolveSchedulerSettings } from '../../shared/job-scheduler/job-scheduler-settings'
import type { QueueJob } from '../../shared/job-scheduler/queue-job-types'
import { VPS_HEAVY_PARAMS } from '../../shared/job-scheduler/vps-heavy-params'
import { leasePlanning } from './lease-tuning'
import { patchNative, planInputs, readParams } from './vps-heavy-config'

const MODEL = fileURLToPath(
  new URL('../../../config/scripts/vps-heavy/hardware-model.py', import.meta.url)
)
const dirs: string[] = []
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'vhh-'))
  dirs.push(dir)
  return dir
}
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

/** Roda o script de verdade (contas e admissão) em máquinas inventadas. */
async function model<T>(mode: 'grid' | 'sim' | 'swap'): Promise<T> {
  const out = execFileSync('python3', [MODEL, mode], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 ** 2,
    env: { ...process.env, HEAVY_STATE_DIR: await tempDir() }
  })
  return JSON.parse(out)
}

type Values = {
  hw: [number, number]
  slots: number
  fastSlots: number
  minJobs: number
  reserveMB: number
  brake: Record<string, number>
  tune: Record<string, number>
}

// fastSlots fica de fora: é o resto da conta inteira (núcleos − pesados × processos) e sobe e desce com os núcleos.
const quantities = (v: Values): number[] => [
  v.slots,
  v.minJobs,
  v.brake.guaranteeJobs,
  v.brake.shortExtra,
  v.tune.minRun
]
/** Memória que sobra para jobs depois de cada reserva. */
const usable = (v: Values): number[] => [
  v.hw[1] - v.tune.marginMB,
  v.hw[1] - v.brake.memReserveMB,
  v.hw[1] - v.reserveMB
]

// O script usa fcntl: não roda no Windows.
describe.skipIf(process.platform === 'win32')('vps-heavy em qualquer hardware', () => {
  // Prazo maior: roda o script Python de verdade numa grade ou fila de máquinas.
  it('é monotônico, cabe na RAM e mantém a ordem dos limiares na grade toda', async () => {
    const grid = await model<Values[]>('grid')
    expect(grid.length).toBe(15 * 16)
    for (const v of grid) {
      const [cpus, mb] = v.hw
      const at = `${cpus} CPUs, ${mb} MB`
      for (const n of [...quantities(v), ...Object.values(v.brake), ...Object.values(v.tune)]) {
        expect(Number.isFinite(n) && n > 0, at).toBe(true)
      }
      expect(v.fastSlots, at).toBeGreaterThan(0)
      expect(v.brake.freeMemMB, at).toBeLessThan(v.brake.freeMemOkMB)
      expect(v.brake.freeMemOkMB, at).toBeLessThan(v.tune.marginMB)
      for (const reserve of [v.tune.marginMB, v.brake.memReserveMB, v.brake.stallSlackMB]) {
        expect(reserve, at).toBeLessThan(mb)
      }
      expect(mb - v.tune.marginMB, at).toBeGreaterThan(1000)
      for (const bigger of grid.filter((o) => o.hw[0] >= cpus && o.hw[1] >= mb)) {
        const before = [...quantities(v), ...usable(v)]
        const after = [...quantities(bigger), ...usable(bigger)]
        const lost = after.findIndex((n, i) => n < before[i])
        expect(lost, `${at} -> ${bigger.hw.join('/')}`).toBe(-1)
      }
    }
  }, 60_000)

  // Prazo maior: roda o script Python de verdade numa grade ou fila de máquinas.
  it('em 8 núcleos e 24 GB fica como hoje', async () => {
    const grid = await model<Values[]>('grid')
    const today = grid.find((v) => v.hw[0] === 8 && v.hw[1] === 24_028)!
    // Hoje o teto é 9; o aprendido do histórico fica a 1 disso.
    expect(today.slots).toBeGreaterThanOrEqual(8)
    expect(today.slots).toBeLessThanOrEqual(10)
    expect(today.fastSlots).toBe(2)
    expect(today.brake).toMatchObject({
      guaranteeJobs: 4,
      shortExtra: 2,
      memReserveMB: 2500,
      freeMemMB: 1200,
      freeMemOkMB: 2000,
      stallSlackMB: 16_000,
      diskMinGB: 5
    })
    expect(today.tune).toMatchObject({ marginMB: 3000, shortReserveMB: 1536, minRun: 2 })
  }, 60_000)

  // Prazo maior: roda o script Python de verdade numa grade ou fila de máquinas.
  it('a fila real não promete mais que a RAM, não para com folga e rende mais na máquina maior', async () => {
    type Sim = { mb: number; peakMemMB: number; makespanS: number; stalledShare: number }
    const runs = await model<Sim[]>('sim')
    for (const [i, run] of runs.entries()) {
      expect(run.peakMemMB).toBeLessThan(run.mb)
      expect(run.stalledShare).toBeLessThan(0.05)
      if (i > 0) {
        expect(run.makespanS).toBeLessThan(runs[i - 1].makespanS)
      }
    }
  }, 300_000)

  // Prazo maior: roda o script Python de verdade numa grade ou fila de máquinas.
  it('troca de máquina vale na primeira decisão; histórico e mistura antigos se ajustam', async () => {
    const out = await model<{
      changes: { first: number; learned: number; budget: number }[]
      scales: { cpu: number; memMB: number }
      fixed: { cpu: number; memMB: number }
      comboBig: number
      hysteresis: number[]
      newRows: number[]
      broken: boolean[]
    }>('swap')
    const [small, big, back, tiny] = out.changes
    for (const change of out.changes) {
      expect(change.first).toBe(Math.min(change.learned, change.budget))
    }
    expect(big.first).toBeGreaterThan(small.first)
    expect(back.first).toBe(small.first)
    expect(tiny.first).toBeLessThan(small.first)
    // Job que usava mais da metade dos 8 núcleos acompanha os 16; o de 1 núcleo não muda.
    expect(out.scales).toMatchObject({ cpu: 12, memMB: 2000 })
    expect(out.fixed).toMatchObject({ cpu: 1, memMB: 1000 })
    expect(out.comboBig).toBeLessThan(0.5)
    const [before, first, second] = out.hysteresis
    expect(first).toBe(before)
    expect(second).not.toBe(before)
    const [mixed, own] = out.newRows
    expect(mixed).toBeGreaterThan(own * 2)
    expect(own).toBe(Math.floor((65_536 - 4955) / ((20 * 8000 + 20 * 2500) / 40)))
    expect(out.broken).toEqual([true, true, true, true, true])
  }, 60_000)

  // Prazo maior: roda o script Python de verdade numa grade ou fila de máquinas.
  it('o app lê o que o script calculou; o que o dono digitou vale por cima', async () => {
    const state = await tempDir()
    const dir = path.join(state, 'config')
    await mkdir(dir)
    await writeFile(path.join(state, 'fake-ncpu'), '16')
    await writeFile(path.join(state, 'fake-total-mb'), '65536')
    const script = fileURLToPath(
      new URL('../../../config/scripts/vps-heavy/vps-heavy', import.meta.url)
    )
    const run = (...args: string[]): string =>
      execFileSync('python3', [script, ...args], {
        encoding: 'utf8',
        stdio: 'pipe',
        env: { ...process.env, HEAVY_STATE_DIR: state, VPS_HEAVY_NATIVE: '0' }
      }).trim()
    run('ls', '--json')
    const slots = Number(run('slots').replace(' (automático)', ''))
    expect(slots).toBeGreaterThan(9)

    const computed = await readParams(dir)
    const hardware = VPS_HEAVY_PARAMS.filter((p) => p.hw).map((p) => p.path)
    expect(computed['brake.guaranteeJobs']).toBe(8)
    expect(computed['tune.marginMB']).toBe(4955)
    // Piso do Orca: os pesados que sempre cabem com a parte inteira de cada um, (16 − 1) ÷ 4.
    expect(computed.minJobs).toBe(3)
    expect(hardware.filter((p) => computed[p] === null)).toEqual([])
    await patchNative(dir, { 'brake.guaranteeJobs': 3 })
    expect((await readParams(dir))['brake.guaranteeJobs']).toBe(3)
    await patchNative(dir, { 'brake.guaranteeJobs': null })
    expect((await readParams(dir))['brake.guaranteeJobs']).toBe(8)

    // O 9 salvo pelo app antigo não é escolha; "auto" vale já para quem ainda traz o 9.
    const file = path.join(dir, 'max-jobs')
    const saved = resolveSchedulerSettings({ concurrencyCeiling: { vps: 9, mac: 3 } })
    expect(saved.concurrencyCeiling).toEqual({ vps: 999, mac: 3 })
    const ceiling = async (): Promise<number> =>
      (await planInputs(saved, 1000, [], [], file)).settings.concurrencyCeiling.vps
    expect(await ceiling()).toBe(slots)
    run('slots', 'auto')
    const lease = { ownerPid: 1, maxJobs: 9, maxJobsFile: file }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: leasePlanning só lê estes campos.
    const job = { id: 'a', status: 'running', host: 'vps', lease } as unknown as QueueJob
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: idem, só slots e host.
    const cap = { host: 'vps', slots: 1 } as HostCapacity
    const out = await leasePlanning(cap, DEFAULT_SCHEDULER_SETTINGS, [job], () => 0.5)
    expect(out.planning.concurrencyCeiling.vps).toBe(slots)
    run('slots', '3')
    expect(await ceiling()).toBe(3)
    run('slots', '400')
    expect(await ceiling()).toBe(400)
    expect(() => run('slots', '1000')).toThrow()
  }, 60_000)
})
