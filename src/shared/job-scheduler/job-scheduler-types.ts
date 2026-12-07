// Contrato compartilhado da fila nativa de comandos pesados (planejador, histórico, UI, integração).
// Tudo que é limite ou peso mora em SchedulerSettings; nenhum valor fixo no código além dos padrões.

export type HostId = 'vps' | 'mac'

export type JobStatus = 'running' | 'waiting'

/** Identidade estável de um comando: o que o histórico agrupa. */
export type JobSignature = {
  /** Chave de agrupamento: `<repo>::<comando normalizado>`. */
  key: string
  repo: string
  /** Comando sem pids, caminhos, hashes e flags voláteis. */
  normalizedCommand: string
  /** Primeiro executável (ex.: pnpm, xcodebuild); base do padrão por tipo de comando. */
  kind: string
}

export type JobRecord = {
  jobId: string
  signature: JobSignature
  command: string
  cwd: string
  status: JobStatus
  /** epoch ms */
  queuedAtMs: number
  startedAtMs: number | null
  /** Maior = mais urgente. */
  priority: number
  /** Jobs com o mesmo grupo nunca rodam juntos. */
  exclusiveGroup: string | null
  /** Host onde roda (running) ou onde foi enfileirado (waiting). */
  host: HostId
  /** Memória em uso agora (running), bytes. */
  memoryBytes: number | null
}

export type HostCapacity = {
  host: HostId
  reachable: boolean
  slots: number
  freeMemoryBytes: number
  /** 0..1 */
  cpuLoad: number
}

export type DurationStats = {
  samples: number
  meanMs: number
  p50Ms: number
  p90Ms: number
  peakMemoryBytes: number
  meanCpu: number
}

export type HistoryEntry = {
  key: string
  kind: string
  /** Últimas durações (ms), mais recente por último; limitado por historyMaxSamplesPerSignature. */
  durationsMs: number[]
  /** Média móvel exponencial da duração (ms). */
  emaMs: number
  peakMemoryBytes: number
  meanCpu: number
  lastSeenMs: number
}

export type Confidence = 'low' | 'medium' | 'high'

export type Estimate = {
  /** Duração total estimada (ms). */
  totalMs: number
  confidence: Confidence
  source: 'history' | 'kind-default' | 'global-default'
  memoryBytes: number
}

export type HostDecisionSource = 'learned' | 'heuristic' | 'exploration' | 'manual'

export type HostDecision = {
  source: HostDecisionSource
  macSuccesses: number
  macFailures: number
}

export type PinnedSignature = {
  signature: string
  label: string
  reason: string
  /** epoch ms */
  since: number
  /** epoch ms, ou null se não expira automaticamente */
  expiresAt: number | null
}

export type PlanEntry = {
  jobId: string
  host: HostId
  /** 0 = roda agora/primeiro. */
  position: number
  etaStartMs: number
  etaEndMs: number
  confidence: Confidence
  /** Motivo curto em português. */
  reason: string
  hostDecision?: HostDecision
}

export type Plan = PlanEntry[]

export type OffloadRules = {
  /** Padrões (regex, sem delimitadores) sobre o comando; vence o allow. */
  deny: string[]
  /** Se vazio, nada vai ao Mac. */
  allow: string[]
}

export type SchedulerSettings = {
  enabled: boolean
  /** Só com true o planejador considera o Mac. */
  offloadEnabled: boolean
  offloadRules: OffloadRules
  slotsPerHost: Record<HostId, number>
  /** Reserva de memória livre por host, bytes (admissão). */
  memoryReserveBytes: Record<HostId, number>
  /** Piso do tempo restante de job rodando, ms. */
  minRemainingMs: number
  /** Duração/memória assumidas sem histórico. */
  defaultDurationMs: number
  defaultMemoryBytes: number
  /** Padrão por tipo de comando (kind -> ms). */
  kindDefaultDurationMs: Record<string, number>
  /** Amostras mínimas para confiança média e alta. */
  confidenceMediumSamples: number
  confidenceHighSamples: number
  /** Peso da média móvel (0..1) e percentil usado como estimativa. */
  emaAlpha: number
  estimatePercentile: 50 | 90
  /** Crédito (ms de estimativa) por ms esperado: anti-starvation. */
  agingPerMs: number
  /** Peso da prioridade explícita no score (menor score roda antes). */
  priorityWeight: number
  /** Tempo máximo (ms) para considerar o Mac alcançável antes de planejar sem ele. */
  macReachTimeoutMs: number
  /** Penalidade (ms equivalentes) por troca de host. */
  hostSwitchPenaltyMs: number
  /** Grupos exclusivos por padrão de comando (regex -> grupo), ex.: supabase local. */
  exclusiveGroupRules: { pattern: string; group: string }[]
  /** Padrões de comando que ficam sempre na VPS (release, medição, supabase local). */
  pinnedToVpsPatterns: string[]
  historyFile: string
  historyMaxEntries: number
  historyMaxSamplesPerSignature: number
  historyExpireDays: number
  historyMaxBytes: number
}

export const DEFAULT_SCHEDULER_SETTINGS: SchedulerSettings = {
  enabled: true,
  offloadEnabled: false,
  offloadRules: {
    allow: [],
    deny: []
  },
  slotsPerHost: { vps: 2, mac: 1 },
  memoryReserveBytes: { vps: 2 * 1024 ** 3, mac: 4 * 1024 ** 3 },
  minRemainingMs: 5_000,
  defaultDurationMs: 120_000,
  defaultMemoryBytes: 2 * 1024 ** 3,
  kindDefaultDurationMs: {
    pnpm: 180_000,
    npm: 180_000,
    vitest: 120_000,
    tsc: 90_000,
    xcodebuild: 600_000,
    gradle: 420_000
  },
  confidenceMediumSamples: 3,
  confidenceHighSamples: 8,
  emaAlpha: 0.3,
  estimatePercentile: 50,
  agingPerMs: 0.5,
  priorityWeight: 60_000,
  macReachTimeoutMs: 8_000,
  hostSwitchPenaltyMs: 0,
  exclusiveGroupRules: [],
  pinnedToVpsPatterns: [],
  historyFile: 'job-scheduler-history.json',
  historyMaxEntries: 500,
  historyMaxSamplesPerSignature: 30,
  historyExpireDays: 60,
  historyMaxBytes: 1024 * 1024
}
