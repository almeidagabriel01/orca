// Classifica a causa de uma falha de comando para a fila aprender o que depende do host.
export type FailureCause =
  | 'missing-tool'
  | 'missing-path'
  | 'local-service'
  | 'host-env'
  | 'timeout'
  | 'code-error'

const MISSING_TOOL =
  /command not found|not recognized as an internal or external command|spawn\s+\S+\s+ENOENT/i
const LOCAL_SERVICE =
  /ECONNREFUSED|EADDRINUSE|address already in use|could not connect to server|cannot connect to the docker|docker daemon|connection refused/i
const MISSING_PATH =
  /cd:\s*[^:\n]+:\s*no such file or directory|ENOENT:\s*no such file or directory/i
const HOST_ENV =
  /bad cpu type|exec format error|cannot execute binary file|EBADPLATFORM|unsupported platform|wrong architecture|GLIBC_|dyld:\s*library not loaded|library not loaded|no space left on device|ENOSPC|cannot allocate memory|ENOMEM/i
const TIMEOUT = /ETIMEDOUT|timed out|timeout exceeded/i

export function classifyFailure(exitCode: number | null, output: string): FailureCause {
  if (exitCode === 127 || MISSING_TOOL.test(output)) {
    return 'missing-tool'
  }
  if (exitCode === 124 || TIMEOUT.test(output)) {
    return 'timeout'
  }
  if (LOCAL_SERVICE.test(output)) {
    return 'local-service'
  }
  if (HOST_ENV.test(output)) {
    return 'host-env'
  }
  if (MISSING_PATH.test(output)) {
    return 'missing-path'
  }
  return 'code-error'
}

/** Causas ligadas ao ambiente/host (no Mac: refaz automaticamente na VPS e fixa a assinatura lá). */
export function isEnvironmentFailure(cause: FailureCause): boolean {
  return (
    cause === 'missing-tool' ||
    cause === 'missing-path' ||
    cause === 'local-service' ||
    cause === 'host-env'
  )
}
