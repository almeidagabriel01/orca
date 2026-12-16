import {
  DEFAULT_SCHEDULER_SETTINGS,
  type HostId,
  type SchedulerSettings
} from './job-scheduler-types'

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const num = (v: unknown, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback

const strings = (v: unknown, fallback: string[]): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '' && x.length < 500)
    : fallback

function perHost(
  v: unknown,
  fallback: Record<HostId, number>,
  min: number
): Record<HostId, number> {
  const r = isRecord(v) ? v : {}
  return { vps: num(r.vps, fallback.vps, min), mac: num(r.mac, fallback.mac, min) }
}

/** O 9 salvo é o padrão antigo, não uma escolha (a do dono mora no native.json `maxJobs`). */
function chosenCeiling(saved: Record<HostId, number>): Record<HostId, number> {
  return saved.vps === 9
    ? { ...saved, vps: DEFAULT_SCHEDULER_SETTINGS.concurrencyCeiling.vps }
    : saved
}

function validRegex(p: string): boolean {
  try {
    new RegExp(p, 'i')
    return true
  } catch {
    return false
  }
}

/** Mescla o que o usuário editou com os padrões; valor inválido volta ao padrão do campo. */
export function resolveSchedulerSettings(raw: unknown): SchedulerSettings {
  const d = DEFAULT_SCHEDULER_SETTINGS
  const r = isRecord(raw) ? raw : {}
  const rules = isRecord(r.offloadRules) ? r.offloadRules : {}
  const regexes = (v: unknown, fb: string[]): string[] => strings(v, fb).filter(validRegex)
  const kinds = isRecord(r.kindDefaultDurationMs)
    ? r.kindDefaultDurationMs
    : d.kindDefaultDurationMs
  const groups = Array.isArray(r.exclusiveGroupRules)
    ? r.exclusiveGroupRules.filter(
        (g): g is { pattern: string; group: string } =>
          isRecord(g) &&
          typeof g.pattern === 'string' &&
          g.pattern.trim() !== '' &&
          typeof g.group === 'string' &&
          validRegex(g.pattern)
      )
    : d.exclusiveGroupRules
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : d.enabled,
    offloadEnabled: typeof r.offloadEnabled === 'boolean' ? r.offloadEnabled : d.offloadEnabled,
    shortLaneSlots: num(r.shortLaneSlots, d.shortLaneSlots, 0, 999),
    shortLaneMaxMs: num(r.shortLaneMaxMs, d.shortLaneMaxMs, 1000),
    shortLaneMemoryCapBytes: num(r.shortLaneMemoryCapBytes, d.shortLaneMemoryCapBytes, 0),
    shortLaneReserveBytes: num(r.shortLaneReserveBytes, d.shortLaneReserveBytes, 0),
    shortLaneMinSamples: num(r.shortLaneMinSamples, d.shortLaneMinSamples, 1),
    brakeEnabled: typeof r.brakeEnabled === 'boolean' ? r.brakeEnabled : d.brakeEnabled,
    brakeCpuPsi: num(r.brakeCpuPsi, d.brakeCpuPsi, 5, 100),
    brakeCpuPsiLow: num(r.brakeCpuPsiLow, d.brakeCpuPsiLow, 1, 100),
    brakeBandReleaseS: num(r.brakeBandReleaseS, d.brakeBandReleaseS, 10, 86_400),
    brakeGuaranteeJobs: num(r.brakeGuaranteeJobs, d.brakeGuaranteeJobs, 1, 999),
    brakeCpuSoft: typeof r.brakeCpuSoft === 'boolean' ? r.brakeCpuSoft : d.brakeCpuSoft,
    brakeStallLatMs: num(r.brakeStallLatMs, d.brakeStallLatMs, 100, 60_000),
    brakeStallPauseTests:
      typeof r.brakeStallPauseTests === 'boolean' ? r.brakeStallPauseTests : d.brakeStallPauseTests,
    brakeStallHalfLifeH: num(r.brakeStallHalfLifeH, d.brakeStallHalfLifeH, 1, 87_600),
    brakeStallSlackMB: num(r.brakeStallSlackMB, d.brakeStallSlackMB, 0),
    brakeStallMemFull: num(r.brakeStallMemFull, d.brakeStallMemFull, 1, 100),
    brakeStallIoFull: num(r.brakeStallIoFull, d.brakeStallIoFull, 1, 100),
    brakeStallSustainS: num(r.brakeStallSustainS, d.brakeStallSustainS, 1, 3600),
    brakeKnownSamples: num(r.brakeKnownSamples, d.brakeKnownSamples, 1, 100),
    brakeStallMaxWaitS: num(r.brakeStallMaxWaitS, d.brakeStallMaxWaitS, 10, 604800),
    brakeMaxPauseS: num(r.brakeMaxPauseS, d.brakeMaxPauseS, 10, 86_400),
    brakeFreeMemMB: num(r.brakeFreeMemMB, d.brakeFreeMemMB, 0),
    projectPriorities: strings(r.projectPriorities, d.projectPriorities).slice(0, 50),
    offloadRules: {
      allow: regexes(rules.allow, d.offloadRules.allow),
      deny: regexes(rules.deny, d.offloadRules.deny)
    },
    slotsPerHost: perHost(r.slotsPerHost, d.slotsPerHost, 1),
    memoryReserveBytes: perHost(r.memoryReserveBytes, d.memoryReserveBytes, 0),
    minRemainingMs: num(r.minRemainingMs, d.minRemainingMs, 0),
    defaultDurationMs: num(r.defaultDurationMs, d.defaultDurationMs, 1000),
    defaultMemoryBytes: num(r.defaultMemoryBytes, d.defaultMemoryBytes, 0),
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: entries were filtered to numbers just above.
    kindDefaultDurationMs: Object.fromEntries(
      Object.entries(kinds).filter(([, v]) => typeof v === 'number' && v >= 1000)
    ) as Record<string, number>,
    confidenceMediumSamples: num(r.confidenceMediumSamples, d.confidenceMediumSamples, 1),
    confidenceHighSamples: num(r.confidenceHighSamples, d.confidenceHighSamples, 1),
    emaAlpha: num(r.emaAlpha, d.emaAlpha, 0.01, 1),
    estimatePercentile:
      r.estimatePercentile === 90 ? 90 : r.estimatePercentile === 50 ? 50 : d.estimatePercentile,
    agingPerMs: num(r.agingPerMs, d.agingPerMs, 0),
    priorityWeight: num(r.priorityWeight, d.priorityWeight, 0),
    macReachTimeoutMs: num(r.macReachTimeoutMs, d.macReachTimeoutMs, 500),
    hostSwitchPenaltyMs: num(r.hostSwitchPenaltyMs, d.hostSwitchPenaltyMs, 0),
    exclusiveGroupRules: groups,
    pinnedToVpsPatterns: regexes(r.pinnedToVpsPatterns, d.pinnedToVpsPatterns),
    vpsHeuristicPatterns: regexes(r.vpsHeuristicPatterns, d.vpsHeuristicPatterns),
    macHeuristicPatterns: regexes(r.macHeuristicPatterns, d.macHeuristicPatterns),
    explorationEnabled:
      typeof r.explorationEnabled === 'boolean' ? r.explorationEnabled : d.explorationEnabled,
    macSuccessesToTrust: num(r.macSuccessesToTrust, d.macSuccessesToTrust, 1),
    macEnvFailureExpireDays: num(r.macEnvFailureExpireDays, d.macEnvFailureExpireDays, 0),
    macOverheadMs: num(r.macOverheadMs, d.macOverheadMs, 0),
    macSpeedFactor: num(r.macSpeedFactor, d.macSpeedFactor, 0.1, 20),
    // Alias vai como argumento do ssh: nada que comece com "-" nem tenha espaço.
    macAlias:
      typeof r.macAlias === 'string' && /^(?:[\w.@][\w.@-]*)?$/.test(r.macAlias)
        ? r.macAlias
        : d.macAlias,
    macProbeCacheMs: num(r.macProbeCacheMs, d.macProbeCacheMs, 0),
    metricsIntervalMs: num(r.metricsIntervalMs, d.metricsIntervalMs, 20),
    killGraceMs: num(r.killGraceMs, d.killGraceMs, 0),
    maxOutputBytes: num(r.maxOutputBytes, d.maxOutputBytes, 1024),
    shell: typeof r.shell === 'string' && r.shell.trim() !== '' ? r.shell.trim() : d.shell,
    finishedJobsKept: num(r.finishedJobsKept, d.finishedJobsKept, 0),
    replanIntervalMs: num(r.replanIntervalMs, d.replanIntervalMs, 50),
    autoConcurrency: typeof r.autoConcurrency === 'boolean' ? r.autoConcurrency : d.autoConcurrency,
    concurrencyFloor: perHost(r.concurrencyFloor, d.concurrencyFloor, 1),
    concurrencyCeiling: chosenCeiling(perHost(r.concurrencyCeiling, d.concurrencyCeiling, 1)),
    importantPatterns: regexes(r.importantPatterns, d.importantPatterns),
    finishingPatterns: regexes(r.finishingPatterns, d.finishingPatterns),
    seedHistoryPath: typeof r.seedHistoryPath === 'string' ? r.seedHistoryPath : d.seedHistoryPath,
    concurrencyRaiseIntervalMs: num(r.concurrencyRaiseIntervalMs, d.concurrencyRaiseIntervalMs, 0),
    concurrencyLowerIntervalMs: num(r.concurrencyLowerIntervalMs, d.concurrencyLowerIntervalMs, 0),
    concurrencyCpuHigh: num(r.concurrencyCpuHigh, d.concurrencyCpuHigh, 0.1, 1),
    concurrencyCpuLow: num(r.concurrencyCpuLow, d.concurrencyCpuLow, 0, 1),
    concurrencySlowdownRatio: num(r.concurrencySlowdownRatio, d.concurrencySlowdownRatio, 1.05),
    concurrencyOomShrink: num(r.concurrencyOomShrink, d.concurrencyOomShrink, 0.1, 0.9),
    concurrencyOomCooldownMs: num(r.concurrencyOomCooldownMs, d.concurrencyOomCooldownMs, 0),
    quickJobMs: num(r.quickJobMs, d.quickJobMs, 0),
    importantBonusMs: num(r.importantBonusMs, d.importantBonusMs, 0),
    finishingBonusMs: num(r.finishingBonusMs, d.finishingBonusMs, 0),
    finishingWindowMs: num(r.finishingWindowMs, d.finishingWindowMs, 0),
    learnedBoostMs: num(r.learnedBoostMs, d.learnedBoostMs, 0),
    learnedBoostMax: num(r.learnedBoostMax, d.learnedBoostMax, 0, 100),
    learnedBoostHalfLifeDays: num(r.learnedBoostHalfLifeDays, d.learnedBoostHalfLifeDays, 0.1),
    maxWaitMs: num(r.maxWaitMs, d.maxWaitMs, 1000),
    historyFile:
      typeof r.historyFile === 'string' && /^[\w.-]+$/.test(r.historyFile)
        ? r.historyFile
        : d.historyFile,
    historyMaxEntries: num(r.historyMaxEntries, d.historyMaxEntries, 1),
    historyMaxSamplesPerSignature: num(
      r.historyMaxSamplesPerSignature,
      d.historyMaxSamplesPerSignature,
      1
    ),
    historyExpireDays: num(r.historyExpireDays, d.historyExpireDays, 1),
    historyMaxBytes: num(r.historyMaxBytes, d.historyMaxBytes, 1024)
  }
}
