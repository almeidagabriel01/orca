// Contrato compartilhado da fila nativa de comandos pesados (planejador, histórico, UI, integração).
// Tudo que é limite ou peso mora em SchedulerSettings; nenhum valor fixo no código além dos padrões.

import type { FailureCause } from './job-failure-cause'

export type { FailureCause } from './job-failure-cause'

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

/** O que o dono do comando já aprendeu dele (histórico do vps-heavy). */
export type CallerEstimate = {
  p50Ms?: number
  p90Ms?: number
  durationMs: number
  memoryBytes: number
  /** Núcleos ocupados em média. */
  cpu: number
  samples: number
  /** Quanto o dono leva para preparar o comando no Mac (cópia e dependências). */
  macSetupMs?: number
}

export type JobRecord = {
  estimate?: CallerEstimate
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
  /** Host exigido (`--host`, job do script, volta do Mac); ausente = o planejador escolhe. */
  pinnedHost?: HostId
  /** Ordem escolhida à mão (arrastar): quem tem vem antes, em ordem crescente. */
  manualRank?: number
  /** Projeto com prioridade que põe este job à frente (aparece no motivo da posição). */
  projectPriority?: string
  /** Job do script: id do lease do Orca que o wrapper já viu concedido e o script ainda barra. */
  grantedLease?: string
  /** Job do script rodando sem CPU há muito tempo (o script já soltou a vaga pesada dele). */
  idle?: boolean
  hold?: boolean
  /** Job do script rodando: o script diz se ocupa vaga do teto (false) ou não (true); ausente em script antigo. */
  light?: boolean
  /** Vaga pedida com `--mac-capable`: o script já conferiu clone no Mac, regras e arquivos. */
  macVetted?: boolean
}

export type HostCapacity = {
  host: HostId
  reachable: boolean
  slots: number
  freeMemoryBytes: number
  /** 0..1 */
  cpuLoad: number
  /** O máximo deste host está no automático (a UI mostra "auto"). */
  auto?: boolean
  /** Pressão medida além da CPU (memória, IO, latência, swap); ausente = sem medida fresca. */
  pressure?: boolean
  /** Freio ativo: quantos jobs ainda podem começar (piso do freio menos o que já roda); ausente = sem freio. */
  brakeRoom?: number
}

export type DurationStats = {
  samples: number
  meanMs: number
  p50Ms: number
  p90Ms: number
  peakMemoryBytes: number
  meanCpu: number
}

/** O que o histórico sabe de uma assinatura em um host. */
export type HostStats = {
  runs: number
  successes: number
  failures: number
  /** Sucessos seguidos desde a última falha de ambiente; é o que libera o Mac. */
  successStreak: number
  lastEnvFailureMs: number | null
  lastFailureCause: FailureCause | null
  /** Média móvel da duração (ms) só dos sucessos neste host. */
  emaMs: number
}

export type HistoryEntry = {
  /** Impulso aprendido das reordenações do usuário (decai com o tempo). */
  boost?: number
  boostAtMs?: number
  hosts?: Partial<Record<HostId, HostStats>>
  key: string
  kind: string
  /** Últimas durações (ms), mais recente por último; limitado por historyMaxSamplesPerSignature. */
  durationsMs: number[]
  memoryPeaks?: number[]
  oomFloorBytes?: number
  /** Média móvel exponencial da duração (ms). */
  emaMs: number
  peakMemoryBytes: number
  meanCpu: number
  lastSeenMs: number
}

export type Confidence = 'low' | 'medium' | 'high'

export type Estimate = Pick<CallerEstimate, 'p50Ms' | 'p90Ms'> & {
  /** Duração total estimada (ms). */
  totalMs: number
  confidence: Confidence
  source: 'history' | 'kind-default' | 'global-default'
  memoryBytes: number
}

/** Por que o host foi escolhido; a UI mostra. */
export type HostDecision = {
  source: 'learned' | 'heuristic' | 'exploration' | 'manual'
  macSuccesses: number
  macFailures: number
}

/** Assinatura fixa na VPS por falha de ambiente no Mac. */
export type PinnedSignature = {
  signature: string
  label: string
  reason: string
  since: number
  expiresAt: number | null
}

export type PlanEntry = {
  hostDecision: HostDecision
  jobId: string
  host: HostId
  /** 0 = roda agora/primeiro. */
  position: number
  etaStartMs: number
  etaEndMs: number
  confidence: Confidence
  /** Motivo curto em português. */
  reason: string
}

export type Plan = PlanEntry[]

/** Substituição manual opcional (avançado); vazia por padrão, o scheduler aprende sozinho. */
export type OffloadRules = {
  /** Padrões (regex) sobre o comando; vence tudo. */
  deny: string[]
  /** Padrões que forçam elegível ao Mac, ignorando o aprendizado (não ignora deny/pinned). */
  allow: string[]
}

export type SchedulerSettings = {
  enabled: boolean
  /** Faixa curta: vagas próprias, fora do máximo, para comando aprendido como curto e leve. 0 desliga. */
  shortLaneSlots: number
  shortLaneMaxMs: number
  /** Teto fixo opcional de memória do curto; 0 = sem teto, vale só o que cabe na memória livre. */
  shortLaneMemoryCapBytes: number
  /** Memória que precisa continuar livre depois de admitir um curto. */
  shortLaneReserveBytes: number
  shortLaneMinSamples: number
  /** Freio de sobrecarga do vps-heavy: liga/desliga e limiares (o resto fica em native.json). */
  brakeEnabled: boolean
  brakeCpuPsi: number
  /** CPU abaixo disto solta o freio; entre este e o limiar de cima só solta depois de brakeBandReleaseS. */
  brakeCpuPsiLow: number
  brakeBandReleaseS: number
  /** Mínimo de comandos que o freio só de CPU nunca barra (memória e disco seguram sempre). */
  brakeGuaranteeJobs: number
  brakeCpuSoft: boolean
  brakeKnownSamples: number
  brakeStallLatMs: number
  brakeStallMemFull: number
  brakeStallIoFull: number
  brakeStallSustainS: number
  brakeStallPauseTests: boolean
  brakeStallHalfLifeH: number
  brakeStallSlackMB: number
  brakeStallMaxWaitS: number
  brakeMaxPauseS: number
  brakeFreeMemMB: number
  /** Projetos cujos comandos passam à frente na espera. */
  projectPriorities: string[]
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
  estimateTuning?: { memPct: number; memFactor: number; tailPct: number; tailFactor: number }
  /** Só comandos que casam usam a cauda (como `tune.tailRx` do script); ausente = todos. */
  estimateTailRx?: string
  /** Crédito (ms de estimativa) por ms esperado: anti-starvation. */
  agingPerMs: number
  /** Peso da prioridade explícita no score (menor score roda antes). */
  priorityWeight: number
  /** Tempo máximo (ms) para considerar o Mac alcançável antes de planejar sem ele. */
  macReachTimeoutMs: number
  /** Penalidade (ms equivalentes) por troca de host. */
  hostSwitchPenaltyMs: number
  /** Substituição manual (avançado, vazio por padrão): regex -> grupo exclusivo. */
  exclusiveGroupRules: { pattern: string; group: string }[]
  /** Substituição manual (avançado, vazio por padrão): comandos sempre na VPS. */
  pinnedToVpsPatterns: string[]
  /** Heurística de partida para assinatura sem histórico: comandos que ficam na VPS (serviço local, segredos, release, medição). */
  vpsHeuristicPatterns: string[]
  /** Heurística de partida: comandos que podem ir ao Mac (teste, typecheck, lint). */
  macHeuristicPatterns: string[]
  /** Exploração: com assinatura não provada, só tenta o Mac se a VPS não tem vaga/memória e o Mac está ocioso. */
  explorationEnabled: boolean
  /** VPS sem vaga agora e Mac livre: o job que pode ir vai ao Mac já (native.json `macWhenVpsFull`). Padrão: sim. */
  macWhenVpsFull?: boolean
  /** Sucessos seguidos no Mac para a assinatura virar elegível sem exploração. */
  macSuccessesToTrust: number
  /** Dias que uma falha de ambiente no Mac fixa a assinatura na VPS; depois disso tenta de novo. */
  macEnvFailureExpireDays: number
  /** Custo fixo de ir ao Mac (sync do workspace, rede), ms, somado à duração estimada. */
  macOverheadMs: number
  /** Multiplicador da duração no Mac quando não há histórico do Mac (1 = igual à VPS). */
  macSpeedFactor: number
  /** Alias ssh do Mac; vazio = a fila nunca executa no Mac. */
  macAlias: string
  /** Validade do resultado da sonda do Mac, ms. */
  macProbeCacheMs: number
  /** Intervalo de amostragem de memória/CPU do job, ms. */
  metricsIntervalMs: number
  /** Espera entre SIGTERM e SIGKILL ao cancelar, ms. */
  killGraceMs: number
  /** Cauda de saída guardada por job, bytes. */
  maxOutputBytes: number
  /** Shell que roda o comando (`<shell> -lc <cmd>`). */
  shell: string
  /** Jobs terminados mantidos para `queue ls`. */
  finishedJobsKept: number
  /** De quanto em quanto tempo a fila replaneja enquanto há job esperando, ms. */
  replanIntervalMs: number
  /** Máximo de jobs simultâneos ajustado sozinho; false = slotsPerHost manda. */
  autoConcurrency: boolean
  concurrencyFloor: Record<HostId, number>
  concurrencyCeiling: Record<HostId, number>
  concurrencyRaiseIntervalMs: number
  concurrencyLowerIntervalMs: number
  /** Carga 0..1: acima de High desce; só sobe até Low. */
  concurrencyCpuHigh: number
  concurrencyCpuLow: number
  /** Duração real / aprendida que conta como queda de vazão. */
  concurrencySlowdownRatio: number
  /** Fração do limite que sobra após morte por memória. */
  concurrencyOomShrink: number
  concurrencyOomCooldownMs: number
  /** Duração até onde o job é "rápido" (só para o motivo mostrado). */
  quickJobMs: number
  importantPatterns: string[]
  finishingPatterns: string[]
  importantBonusMs: number
  finishingBonusMs: number
  finishingWindowMs: number
  learnedBoostMs: number
  learnedBoostMax: number
  learnedBoostHalfLifeDays: number
  /** Espera depois da qual o job passa na frente de todos. */
  maxWaitMs: number
  /** history.jsonl do vps-heavy importado uma vez; vazio desliga. */
  seedHistoryPath: string
  historyFile: string
  historyMaxEntries: number
  historyMaxSamplesPerSignature: number
  historyExpireDays: number
  historyMaxBytes: number
}

export const DEFAULT_SCHEDULER_SETTINGS: SchedulerSettings = {
  enabled: true,
  shortLaneSlots: 2,
  shortLaneMaxMs: 300_000,
  shortLaneMemoryCapBytes: 0,
  shortLaneReserveBytes: 1.5 * 1024 ** 3,
  shortLaneMinSamples: 2,
  brakeEnabled: true,
  brakeCpuPsi: 80,
  brakeCpuPsiLow: 60,
  brakeBandReleaseS: 120,
  brakeGuaranteeJobs: 4,
  brakeCpuSoft: true,
  brakeStallLatMs: 1500,
  brakeStallPauseTests: true,
  brakeStallHalfLifeH: 720,
  brakeStallSlackMB: 16_000,
  brakeStallMemFull: 30,
  brakeStallIoFull: 60,
  brakeStallSustainS: 6,
  brakeKnownSamples: 2,
  brakeStallMaxWaitS: 3600,
  brakeMaxPauseS: 300,
  brakeFreeMemMB: 1200,
  projectPriorities: [],
  offloadEnabled: false,
  offloadRules: { allow: [], deny: [] },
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
  vpsHeuristicPatterns: [
    'supabase|docker|compose|localhost|127\\.0\\.0\\.1|--port|:\\d{4}\\b',
    '\\b(release|publish|deploy|notarize|codesign)\\b',
    'benchmark|lighthouse|perf|measure|medi[cç][aã]o',
    '\\.env|secret|token|credential|~/|/etc/|/var/'
  ],
  macHeuristicPatterns: ['\\b(test|vitest|jest|typecheck|tsc|lint|eslint|oxlint|check|format)\\b'],
  explorationEnabled: true,
  macSuccessesToTrust: 2,
  macEnvFailureExpireDays: 7,
  macOverheadMs: 30_000,
  macSpeedFactor: 1,
  macAlias: 'mac',
  macProbeCacheMs: 15_000,
  metricsIntervalMs: 2_000,
  killGraceMs: 5_000,
  maxOutputBytes: 256 * 1024,
  shell: 'sh',
  finishedJobsKept: 100,
  replanIntervalMs: 5_000,
  autoConcurrency: true,
  concurrencyFloor: { vps: 1, mac: 1 },
  concurrencyCeiling: { vps: 9, mac: 3 },
  concurrencyRaiseIntervalMs: 60_000,
  concurrencyLowerIntervalMs: 10_000,
  concurrencyCpuHigh: 0.98,
  concurrencyCpuLow: 0.8,
  concurrencySlowdownRatio: 1.6,
  concurrencyOomShrink: 0.5,
  concurrencyOomCooldownMs: 600_000,
  quickJobMs: 60_000,
  importantPatterns: [
    '\\b(release|deploy|publish)\\b|eas(-cli\\S*)? build|bundleRelease|xcodebuild .*archive'
  ],
  finishingPatterns: ['release|port[aã]o|\\bgate\\b|notariz|eas submit'],
  importantBonusMs: 300_000,
  finishingBonusMs: 600_000,
  finishingWindowMs: 3_600_000,
  learnedBoostMs: 120_000,
  learnedBoostMax: 5,
  learnedBoostHalfLifeDays: 7,
  maxWaitMs: 1_800_000,
  seedHistoryPath: '~/.cache/vps-heavy/history.jsonl',
  historyFile: 'job-scheduler-history.json',
  historyMaxEntries: 500,
  historyMaxSamplesPerSignature: 30,
  historyExpireDays: 60,
  historyMaxBytes: 1024 * 1024
}
