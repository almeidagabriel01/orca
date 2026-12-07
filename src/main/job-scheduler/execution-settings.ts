// Parâmetros de execução da fila nativa; editáveis nas configurações do Orca (mesmo padrão no Mac e na VPS).
export type ExecutionSettings = {
  /** Alias ssh do Mac (peer do vps-heavy). Vazio = Mac desligado para execução. */
  macAlias: string
  /** Tempo limite da sonda de alcance do Mac, ms. */
  macProbeTimeoutMs: number
  /** Validade do resultado da sonda, ms. */
  macProbeCacheMs: number
  /** Intervalo de amostragem de memória/CPU do job, ms. */
  metricsIntervalMs: number
  /** Espera entre SIGTERM e SIGKILL ao cancelar, ms. */
  killGraceMs: number
  /** Cauda de saída guardada por job, bytes. */
  maxOutputBytes: number
  /** Shell que roda o comando (`<shell> -lc <cmd>`). */
  shell: string
  /** Jobs terminados mantidos na lista para `queue ls`/`get`. */
  finishedJobsKept: number
}

export const DEFAULT_EXECUTION_SETTINGS: ExecutionSettings = {
  macAlias: '',
  macProbeTimeoutMs: 5_000,
  macProbeCacheMs: 15_000,
  metricsIntervalMs: 2_000,
  killGraceMs: 5_000,
  maxOutputBytes: 256 * 1024,
  shell: 'sh',
  finishedJobsKept: 100
}

export function resolveExecutionSettings(partial?: Partial<ExecutionSettings>): ExecutionSettings {
  return { ...DEFAULT_EXECUTION_SETTINGS, ...partial }
}
