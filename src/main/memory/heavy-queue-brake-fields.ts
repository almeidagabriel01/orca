import type { HeavyCommandJob } from '../../shared/diagnostics/process-stats-types'

/** Pause and project-priority fields of one `vps-heavy ls --json` row (epoch seconds in, ms out). */
export function parseHeavyBrakeFields(
  value: Record<string, unknown>,
  running: boolean
): Pick<HeavyCommandJob, 'pausedAt' | 'pauseWhy' | 'pausedBy' | 'projectPriority'> {
  const { pausedAt, pauseWhy, pausedBy, projectPriority } = value
  return {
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
