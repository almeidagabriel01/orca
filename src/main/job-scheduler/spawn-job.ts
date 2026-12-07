import { spawnNativeProcess } from '@orca/process-host/native-process-spawn'
import type { ExecOutcome } from './executor-types'
import { createPeakTracker } from './process-metrics'
import type { ExecutionSettings } from './execution-settings'

export type Usage = { memoryBytes: number; cpu: number }

export type SpawnSpec = {
  file: string
  args: string[]
  cwd?: string
  /** Mata o job inteiro (local: grupo de processos). */
  detached?: boolean
}

export type SpawnOptions = {
  signal: AbortSignal
  settings: Pick<ExecutionSettings, 'metricsIntervalMs' | 'killGraceMs' | 'maxOutputBytes'>
  /** Uso atual do job; recebe o pid do processo lançado. null = não mediu. */
  sample: (pid: number) => Promise<Usage | null>
  /** Cada pedaço de saída, antes do corte da cauda. */
  onData?: (chunk: string) => void
  /** Decide o fim a partir da saída/código; por padrão, o código do processo. */
  classify?: (exit: { code: number | null; signal: string | null; output: string }) => {
    outcome:
      | { kind: 'exited'; exitCode: number | null; signal: string | null }
      | { kind: 'host-lost'; reason: string }
    output: string
  }
}

/** Roda um processo, junta cauda da saída e pico de memória/CPU; cancela por sinal com SIGTERM e depois SIGKILL. */
export function runSpawned(spec: SpawnSpec, options: SpawnOptions): Promise<ExecOutcome> {
  const { signal, settings } = options
  const startedAt = Date.now()
  const tracker = createPeakTracker()
  let output = ''
  const finish = (body: Pick<ExecOutcome, 'kind'> & Record<string, unknown>, tail: string) =>
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the body carries the discriminant and every outcome field merged here.
    ({
      ...body,
      ...tracker.result(),
      durationMs: Date.now() - startedAt,
      outputTail: tail
    }) as ExecOutcome

  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(finish({ kind: 'cancelled' }, ''))
      return
    }
    const child = spawnNativeProcess(spec.file, spec.args, {
      cwd: spec.cwd,
      detached: spec.detached && process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let cancelled = false
    let settled = false
    const collect = (chunk: Buffer): void => {
      options.onData?.(chunk.toString('utf8'))
      output = (output + chunk.toString('utf8')).slice(-settings.maxOutputBytes)
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)

    const kill = (sig: NodeJS.Signals): void => {
      try {
        if (spec.detached && process.platform !== 'win32' && child.pid) {
          process.kill(-child.pid, sig)
        } else if (child.pid) {
          child.kill(sig)
        }
      } catch {
        // Já saiu.
      }
    }
    let sampleTimer: ReturnType<typeof setTimeout> | null = null
    const scheduleSample = (): void => {
      if (settled) {
        return
      }
      sampleTimer = setTimeout(() => {
        if (settled) {
          return
        }
        if (child.pid === undefined) {
          scheduleSample()
          return
        }
        options
          .sample(child.pid)
          .then((usage) => usage && tracker.add(usage))
          .catch(() => {})
          .finally(() => {
            scheduleSample()
          })
      }, settings.metricsIntervalMs)
      sampleTimer.unref()
    }
    scheduleSample()
    const onAbort = (): void => {
      cancelled = true
      kill('SIGTERM')
      setTimeout(() => kill('SIGKILL'), settings.killGraceMs).unref()
    }
    signal.addEventListener('abort', onAbort, { once: true })

    const done = (body: Parameters<typeof finish>[0], tail: string): void => {
      if (settled) {
        return
      }
      settled = true
      if (sampleTimer !== null) {
        clearTimeout(sampleTimer)
        sampleTimer = null
      }
      signal.removeEventListener('abort', onAbort)
      resolve(finish(body, tail))
    }
    child.on('error', (error) =>
      done({ kind: 'host-lost', reason: `spawn: ${error.message}` }, output)
    )
    child.on('close', (code, sig) => {
      if (cancelled) {
        done({ kind: 'cancelled' }, output)
        return
      }
      const classified = options.classify?.({ code, signal: sig, output }) ?? {
        outcome: { kind: 'exited' as const, exitCode: code, signal: sig },
        output
      }
      done(classified.outcome, classified.output)
    })
  })
}
