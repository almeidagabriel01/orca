import type { HeavyCommandQueue } from '../../shared/diagnostics/process-stats-types'

const CONTROLLED_QUEUE_KEEP_MS = 120_000

/** A listing that failed once must not take the controls away: the last controllable one stays for a while. */
export function preferControlledQueue(
  next: HeavyCommandQueue | null,
  last: HeavyCommandQueue | null,
  now: number
): HeavyCommandQueue | null {
  return next && !next.controls && last && now - last.readAt < CONTROLLED_QUEUE_KEEP_MS
    ? last
    : next
}

let lastControlled: HeavyCommandQueue | null = null

/** The sampler's filter: remembers each controllable listing and serves it over a degraded one. */
export function keepControlledQueue(next: HeavyCommandQueue | null): HeavyCommandQueue | null {
  if (next?.controls) {
    lastControlled = next
  }
  return preferControlledQueue(next, lastControlled, Date.now())
}
