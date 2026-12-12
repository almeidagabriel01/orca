/** Causa de falha classificada. As quatro primeiras são do ambiente do host e fixam a assinatura na VPS. */
export type FailureCause =
  | 'host-env'
  | 'missing-tool'
  | 'local-service'
  | 'missing-path'
  | 'timeout'
  | 'code-error'
  /** Morto por falta de memória (SIGKILL/SIGTERM do earlyoom). */
  | 'out-of-memory'

export const HOST_ENV_FAILURE_CAUSES: readonly FailureCause[] = [
  'host-env',
  'missing-tool',
  'local-service',
  'missing-path'
]
