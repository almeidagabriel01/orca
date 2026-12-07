import {
  DEFAULT_SCHEDULER_SETTINGS,
  type HostId,
  type SchedulerSettings
} from './job-scheduler-types'

const HOSTS: HostId[] = ['vps', 'mac']

function num(value: unknown, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback
}

function strings(value: unknown, fallback: string[]): string[] {
  return Array.isArray(value)
    ? value
        .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
        .map((v) => v.trim())
    : fallback
}

function perHost(value: unknown, fallback: Record<HostId, number>, min: number) {
  const raw = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  return Object.fromEntries(HOSTS.map((h) => [h, num(raw[h], fallback[h], min)])) as Record<
    HostId,
    number
  >
}

/** Stored values may be partial or from an older version: fill and clamp each field from the defaults. */
export function resolveSchedulerSettings(stored: unknown): SchedulerSettings {
  const d = DEFAULT_SCHEDULER_SETTINGS
  const s = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<string, unknown>
  const rules = (
    typeof s.offloadRules === 'object' && s.offloadRules !== null ? s.offloadRules : {}
  ) as Record<string, unknown>
  const kinds =
    typeof s.kindDefaultDurationMs === 'object' && s.kindDefaultDurationMs !== null
      ? Object.fromEntries(
          Object.entries(s.kindDefaultDurationMs).filter(
            (e): e is [string, number] => typeof e[1] === 'number' && e[1] > 0
          )
        )
      : d.kindDefaultDurationMs
  const groups = Array.isArray(s.exclusiveGroupRules)
    ? s.exclusiveGroupRules.filter(
        (r): r is { pattern: string; group: string } =>
          typeof r?.pattern === 'string' && typeof r?.group === 'string' && r.pattern !== ''
      )
    : d.exclusiveGroupRules
  return {
    enabled: typeof s.enabled === 'boolean' ? s.enabled : d.enabled,
    offloadEnabled: typeof s.offloadEnabled === 'boolean' ? s.offloadEnabled : d.offloadEnabled,
    offloadRules: {
      allow: strings(rules.allow, d.offloadRules.allow),
      deny: strings(rules.deny, d.offloadRules.deny)
    },
    slotsPerHost: perHost(s.slotsPerHost, d.slotsPerHost, 1),
    memoryReserveBytes: perHost(s.memoryReserveBytes, d.memoryReserveBytes, 0),
    minRemainingMs: num(s.minRemainingMs, d.minRemainingMs, 0),
    defaultDurationMs: num(s.defaultDurationMs, d.defaultDurationMs, 1000),
    defaultMemoryBytes: num(s.defaultMemoryBytes, d.defaultMemoryBytes, 0),
    kindDefaultDurationMs: kinds,
    confidenceMediumSamples: num(s.confidenceMediumSamples, d.confidenceMediumSamples, 1),
    confidenceHighSamples: num(s.confidenceHighSamples, d.confidenceHighSamples, 1),
    emaAlpha: num(s.emaAlpha, d.emaAlpha, 0.01, 1),
    estimatePercentile:
      s.estimatePercentile === 90 ? 90 : s.estimatePercentile === 50 ? 50 : d.estimatePercentile,
    agingPerMs: num(s.agingPerMs, d.agingPerMs, 0),
    priorityWeight: num(s.priorityWeight, d.priorityWeight, 0),
    macReachTimeoutMs: num(s.macReachTimeoutMs, d.macReachTimeoutMs, 500),
    hostSwitchPenaltyMs: num(s.hostSwitchPenaltyMs, d.hostSwitchPenaltyMs, 0),
    exclusiveGroupRules: groups,
    pinnedToVpsPatterns: strings(s.pinnedToVpsPatterns, d.pinnedToVpsPatterns),
    historyFile: typeof s.historyFile === 'string' && s.historyFile ? s.historyFile : d.historyFile,
    historyMaxEntries: num(s.historyMaxEntries, d.historyMaxEntries, 10),
    historyMaxSamplesPerSignature: num(
      s.historyMaxSamplesPerSignature,
      d.historyMaxSamplesPerSignature,
      3
    ),
    historyExpireDays: num(s.historyExpireDays, d.historyExpireDays, 1),
    historyMaxBytes: num(s.historyMaxBytes, d.historyMaxBytes, 10_000)
  }
}
