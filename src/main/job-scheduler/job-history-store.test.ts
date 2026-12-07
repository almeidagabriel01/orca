import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveSchedulerSettings } from '../../shared/job-scheduler/job-scheduler-settings'
import { createJobHistoryStore } from './job-history-store'
import { computeSignature } from './job-signature'

const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

describe('settings', () => {
  it('inválido volta ao padrão; override vale', () => {
    const s = resolveSchedulerSettings({
      minRemainingMs: -5,
      emaAlpha: 'x',
      slotsPerHost: { vps: 4 },
      pinnedToVpsPatterns: ['(', 'ok']
    })
    expect(s.minRemainingMs).toBe(0)
    expect(s.emaAlpha).toBe(0.3)
    expect(s.slotsPerHost).toEqual({ vps: 4, mac: 1 })
    expect(s.pinnedToVpsPatterns).toEqual(['ok'])
  })
})

describe('histórico persistido', () => {
  it('grava com flush e recarrega em outra instância', async () => {
    const storageDir = mkdtempSync(join(tmpdir(), 'jobhist-'))
    dirs.push(storageDir)
    const make = () =>
      createJobHistoryStore({
        storageDir,
        getSettings: () => resolveSchedulerSettings({}),
        now: () => 1000
      })
    const a = make()
    await a.record({
      command: 'pnpm test',
      cwd: '/x/workspaces/r/b',
      durationMs: 5000,
      peakMemoryBytes: 1,
      cpu: 1
    })
    await a.flush()
    const b = make()
    await b.load()
    expect(b.get()[computeSignature('pnpm test', '/x/workspaces/r/b').key]?.durationsMs).toEqual([
      5000
    ])
  })
})
