import { describe, expect, it } from 'vitest'
import { createCpuDeliveryMeter, sampleCpuDelivery } from './host-cpu-delivery'

const CORES = 12
const WINDOW_MS = 5_000

// A /proc/stat whose counters advance by so many cores over one window per step.
function host() {
  let at = 1_000
  const counters = [1_000, 0, 0, 1_000, 100, 0, 0]
  const meter = createCpuDeliveryMeter()
  const read = (ms: number) => {
    const [user, nice, system, idle, iowait, irq, softirq] = counters
    // Steal and guest are large on purpose: neither may enter the sum.
    const stat = `cpu  ${user} ${nice} ${system} ${idle} ${iowait} ${irq} ${softirq} 999999 999999 0\ncpu0 1 1 1 1 1 1 1 0 0 0\n`
    return meter(stat, CORES, (at += ms))
  }
  return {
    counters,
    first: () => read(0),
    step: (busyCores: number, freeCores: number, ms = WINDOW_MS) => {
      counters[0] += (busyCores * ms) / 10
      counters[3] += (freeCores * ms) / 10
      return read(ms)
    }
  }
}

describe('createCpuDeliveryMeter', () => {
  it('has nothing to say on the first cycle', () => {
    expect(host().first()).toBeUndefined()
  })

  it('counts the cores that arrive and the ones in use when some never do', () => {
    const vm = host()
    vm.first()
    expect(vm.step(4.8, 1.7)).toEqual({ used: 4.8, delivered: 6.5, short: false })
  })

  it('closes on the contracted total when nothing is lost, idle included', () => {
    const vm = host()
    vm.first()
    expect(vm.step(9, 3)).toEqual({ used: 9, delivered: 12, short: false })
    expect(vm.step(0, 12)).toEqual({ used: 0, delivered: 12, short: false })
  })

  it('never reports more cores than the machine has', () => {
    const vm = host()
    vm.first()
    expect(vm.step(13, 0)).toEqual({ used: 12, delivered: 12, short: false })
  })

  it('keeps the last reading until a window of five seconds has passed', () => {
    const vm = host()
    vm.first()
    expect(vm.step(1, 1, 2_000)).toBeUndefined()
    const reading = vm.step(5, 7, 3_000)
    expect(reading?.delivered).toBeCloseTo(8)
    expect(vm.step(12, 0, 1_000)).toBe(reading)
  })

  it('flags a shortfall only after two minutes in a row, and clears it on recovery', () => {
    const vm = host()
    vm.first()
    for (let i = 0; i < 23; i++) {
      expect(vm.step(4, 2)?.short).toBe(false)
    }
    expect(vm.step(4, 2)?.short).toBe(true)
    expect(vm.step(4, 8)?.short).toBe(false)
    expect(vm.step(4, 2)?.short).toBe(false)
  })

  it('tolerates losing up to 15% of the cores', () => {
    const vm = host()
    vm.first()
    expect(vm.step(8, 2.3, 300_000)?.short).toBe(false)
    expect(vm.step(8, 2.1, 300_000)?.short).toBe(true)
  })

  it.each([
    ['one counter going back', 4],
    ['a restart that zeroes the counters', null]
  ])('discards the sample on %s', (_name, field) => {
    const vm = host()
    vm.first()
    const before = vm.step(4.8, 1.7)
    if (field === null) {
      vm.counters.fill(0)
    } else {
      vm.counters[field] -= 50
    }
    expect(vm.step(0, 0)).toBe(before)
    expect(vm.step(9, 3)).toEqual({ used: 9, delivered: 12, short: false })
  })
})

describe('sampleCpuDelivery', () => {
  it.each(['darwin', 'win32'] as const)(
    'says %s has no delivered-core measure',
    async (platform) => {
      expect(await sampleCpuDelivery(platform)).toBeNull()
    }
  )
})
