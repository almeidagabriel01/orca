import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SCHEDULER_SETTINGS } from '../../shared/job-scheduler/job-scheduler-types'
import {
  mirrorBrakeSettings,
  patchNative,
  mirrorProjectPriorities,
  readProjectPriorities
} from './vps-heavy-config'
import { readBrake, readBrakeFloor, readBrakeOver } from './vps-heavy-brake-state'

const NOW = 1_800_000_000_000

describe('vps-heavy config files', () => {
  it('keeps CLI-set expiry and unrelated native.json keys when the panel changes the list', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'vh-'))
    await writeFile(
      path.join(dir, 'priorities.json'),
      JSON.stringify({ projects: { alpha: { until: NOW / 1000 + 3600 } } })
    )
    await writeFile(
      path.join(dir, 'native.json'),
      JSON.stringify({ orca: '/x', brake: { sustainS: 9 } })
    )
    await mirrorProjectPriorities(dir, ['alpha'], ['alpha', 'beta'])
    await mirrorBrakeSettings(dir, DEFAULT_SCHEDULER_SETTINGS, {
      ...DEFAULT_SCHEDULER_SETTINGS,
      brakeEnabled: false
    })
    const priorities = await readProjectPriorities(dir, NOW)
    expect([...priorities.keys()]).toEqual(['alpha', 'beta'])
    expect(priorities.get('alpha')).toBe(NOW / 1000 + 3600)
    expect(JSON.parse(await readFile(path.join(dir, 'native.json'), 'utf8'))).toEqual({
      orca: '/x',
      brake: { sustainS: 9, enabled: false }
    })
  })

  it('preserves a malformed native.json instead of overwriting unrelated keys', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'vh-'))
    const file = path.join(dir, 'native.json')
    await writeFile(file, '{"keep":')
    await expect(patchNative(dir, { maxJobs: 4 })).rejects.toThrow()
    expect(await readFile(file, 'utf8')).toBe('{"keep":')
  })

  it('drops expired priorities and ignores a stale brake state', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'vh-'))
    await writeFile(
      path.join(dir, 'priorities.json'),
      JSON.stringify({ projects: { old: { until: NOW / 1000 - 1 } } })
    )
    await writeFile(
      path.join(dir, 'brake-state.json'),
      JSON.stringify({ enabled: true, over: true, ts: NOW / 1000 - 120 })
    )
    expect((await readProjectPriorities(dir, NOW)).size).toBe(0)
    expect(await readBrakeOver(dir, NOW)).toBe(false)
    expect(await readBrakeFloor(dir, NOW)).toBeNull()
  })

  it('limits the Orca only while a brake that is not CPU-only is over', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'vh-'))
    const write = (state: object): Promise<void> =>
      writeFile(path.join(dir, 'brake-state.json'), JSON.stringify({ ts: NOW / 1000, ...state }))
    await write({ enabled: true, over: true, cpuOnly: true, floor: 4 })
    expect(await readBrakeFloor(dir, NOW)).toBeNull()
    expect(await readBrakeOver(dir, NOW)).toBe(true)
    await write({ enabled: true, over: true })
    expect(await readBrakeFloor(dir, NOW)).toBe(0)
    await patchNative(dir, { 'brake.enabled': false })
    expect(await readBrakeFloor(dir, NOW)).toBeNull()
    await patchNative(dir, { 'brake.enabled': true })
    await write({ enabled: true, over: false, floor: 4 })
    expect(await readBrakeFloor(dir, NOW)).toBeNull()
  })

  it('outside load lets one job in (floor 1); a queue-caused brake keeps 0', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'vh-'))
    const write = (state: object): Promise<void> =>
      writeFile(path.join(dir, 'brake-state.json'), JSON.stringify({ ts: NOW / 1000, ...state }))
    await write({ enabled: true, over: true, outside: true })
    expect(await readBrakeFloor(dir, NOW)).toBe(1)
    await write({ enabled: true, over: true, outside: false })
    expect(await readBrakeFloor(dir, NOW)).toBe(0)
    await write({ enabled: true, over: true, cpuOnly: true, outside: true })
    expect(await readBrakeFloor(dir, NOW)).toBeNull()
    await write({ enabled: true, over: false, outside: true })
    expect(await readBrakeFloor(dir, NOW)).toBeNull()
  })

  it('counts swap traffic only with swap use at swapPctMin or more, like the script', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'vh-'))
    const write = (signals: object): Promise<void> =>
      writeFile(
        path.join(dir, 'brake-state.json'),
        JSON.stringify({ ts: NOW / 1000, enabled: true, over: false, signals })
      )
    await write({ swapIO: 200, swapPct: 10, availMB: 8000 })
    expect((await readBrake(dir, NOW)).pressure).toBe(false)
    await write({ swapIO: 200, swapPct: 25, availMB: 8000 })
    expect((await readBrake(dir, NOW)).pressure).toBe(true)
    await patchNative(dir, { 'brake.swapPctMin': 5 })
    await write({ swapIO: 200, swapPct: 10, availMB: 8000 })
    expect((await readBrake(dir, NOW)).pressure).toBe(true)
  })

  it('a native.json created by the panel never turns the Orca queue on', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'vh-'))
    const file = path.join(dir, 'native.json')
    await patchNative(dir, { 'brake.sustainS': 9 })
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      nativeQueue: false,
      brake: { sustainS: 9 }
    })
    // Arquivo que já existe fica como está (sem nativeQueue = ligado no script).
    await writeFile(file, JSON.stringify({ orca: '/x' }))
    await patchNative(dir, { 'tune.headS': 60 })
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ orca: '/x', tune: { headS: 60 } })
    // O próprio patch pode ligar.
    await rm(file)
    await patchNative(dir, { nativeQueue: true })
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ nativeQueue: true })
  })
})
