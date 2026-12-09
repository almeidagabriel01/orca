import type { HeavyCommandJob } from '../../shared/diagnostics/process-stats-types'

/** Pause and project-priority fields of one `vps-heavy ls --json` row (epoch seconds in, ms out). */
export function parseHeavyBrakeFields(
  value: Record<string, unknown>,
  running: boolean
): Pick<
  HeavyCommandJob,
  'pausedAt' | 'pauseWhy' | 'pausedBy' | 'projectPriority' | 'frozen' | 'extStopped'
> {
  const { pausedAt, pauseWhy, pausedBy, projectPriority, frozen, extStopped } = value
  const mb = (v: unknown): number =>
    typeof v === 'number' && v >= 0 && v < 1e7 ? Math.round(v) : 0
  const f =
    typeof frozen === 'object' && frozen !== null
      ? Object.fromEntries(Object.entries(frozen))
      : null
  return {
    ...(running && extStopped === true ? { extStopped: true } : {}),
    ...(running && f
      ? { frozen: { memMB: mb(f.memMB), swapMB: mb(f.swapMB), containers: mb(f.containers) } }
      : {}),
    ...(running && typeof pausedAt === 'number' && Number.isFinite(pausedAt) && pausedAt > 0
      ? {
          pausedAt: pausedAt * 1000,
          ...(typeof pauseWhy === 'string' ? { pauseWhy: pauseWhy.slice(0, 120) } : {}),
          pausedBy: pausedBy === 'dono' || pausedBy === 'externo' ? pausedBy : 'freio'
        }
      : {}),
    ...(typeof projectPriority === 'string' && projectPriority
      ? { projectPriority: projectPriority.slice(0, 80) }
      : {})
  }
}
