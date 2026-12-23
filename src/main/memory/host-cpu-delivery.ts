import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import type { CpuCoreDelivery } from '../../shared/diagnostics/process-stats-types'

// ponytail: /proc/stat counts in USER_HZ, 100 on the architectures we ship; no getconf per sample.
const TICKS_PER_SECOND = 100
// Why: shorter windows are too noisy for tick counting.
const MIN_WINDOW_MS = 5_000
/** A window is short when more than this share of the cores does not arrive. */
const SHORTFALL_SHARE = 0.15
/** Short windows must add up to this long before the host is flagged. */
const SHORTFALL_SUSTAINED_MS = 120_000

type Sample = { ticks: number[]; at: number }

// user, nice, system, idle, iowait, irq, softirq; steal never arrived and guest is inside user.
function parseProcStatTicks(stat: string): number[] | null {
  const ticks = /^cpu +(.*)$/m.exec(stat)?.[1].trim().split(/\s+/).slice(0, 7).map(Number)
  return ticks?.length === 7 && ticks.every((n) => Number.isFinite(n) && n >= 0) ? ticks : null
}

/** Cores the machine really gets, counted as CPU ticks against the monotonic clock. */
export function createCpuDeliveryMeter(): (
  stat: string,
  cores: number,
  now: number
) => CpuCoreDelivery | undefined {
  let previous: Sample | null = null
  let last: CpuCoreDelivery | undefined
  let shortMs = 0
  return (stat, cores, now) => {
    const ticks = parseProcStatTicks(stat)
    if (!ticks) {
      return last
    }
    if (!previous) {
      previous = { ticks, at: now }
      return undefined
    }
    const elapsedMs = now - previous.at
    const delta = ticks.map((n, i) => n - previous!.ticks[i])
    const backwards = delta.some((n) => n < 0)
    if (!backwards && elapsedMs < MIN_WINDOW_MS) {
      return last
    }
    previous = { ticks, at: now }
    // A counter that went back (reset, iowait correction) makes the window meaningless.
    if (backwards) {
      return last
    }
    const coresOf = (sum: number): number => (sum / TICKS_PER_SECOND / elapsedMs) * 1000
    const total = delta.reduce((sum, n) => sum + n, 0)
    const delivered = Math.min(cores, coresOf(total))
    const used = Math.min(delivered, coresOf(total - delta[3] - delta[4]))
    shortMs = delivered < cores * (1 - SHORTFALL_SHARE) ? shortMs + elapsedMs : 0
    last = { used, delivered, short: shortMs >= SHORTFALL_SUSTAINED_MS }
    return last
  }
}

const meter = createCpuDeliveryMeter()

/** Null where there is no procfs to count from; undefined until a first window has passed. */
export async function sampleCpuDelivery(
  platform: NodeJS.Platform
): Promise<CpuCoreDelivery | null | undefined> {
  if (platform !== 'linux') {
    return null
  }
  try {
    const stat = await readFile(path.join(path.sep, 'proc', 'stat'), 'utf8')
    return meter(stat, os.cpus().length, performance.now())
  } catch (error) {
    return isDefinitiveAbsence(error) ? null : undefined
  }
}
