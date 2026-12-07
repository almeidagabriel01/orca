import { describe, expect, it } from 'vitest'
import { resolveSchedulerSettings } from './job-scheduler-settings'
import { DEFAULT_SCHEDULER_SETTINGS } from './job-scheduler-types'

describe('resolveSchedulerSettings', () => {
  it('returns the defaults for nothing or junk', () => {
    expect(resolveSchedulerSettings(undefined)).toEqual(DEFAULT_SCHEDULER_SETTINGS)
    expect(resolveSchedulerSettings('x')).toEqual(DEFAULT_SCHEDULER_SETTINGS)
  })
  it('keeps valid overrides, clamps and drops bad fields', () => {
    const r = resolveSchedulerSettings({
      offloadEnabled: true,
      slotsPerHost: { vps: 4, mac: -3 },
      emaAlpha: 7,
      estimatePercentile: 33,
      pinnedToVpsPatterns: ['a', '', 5]
    })
    expect(r.offloadEnabled).toBe(true)
    expect(r.slotsPerHost).toEqual({ vps: 4, mac: 1 })
    expect(r.emaAlpha).toBe(1)
    expect(r.estimatePercentile).toBe(50)
    expect(r.pinnedToVpsPatterns).toEqual(['a'])
  })
})
