import { join } from 'node:path'
import type { SchedulerSettings } from '../../shared/job-scheduler/job-scheduler-types'
import { loadHistory, pruneHistory, recordRun, saveHistory, type JobHistory } from './job-history'
import { computeSignature } from './job-signature'

export type FinishedRunMetrics = {
  command: string
  cwd: string
  durationMs: number
  peakMemoryBytes: number
  cpu: number
}

const SAVE_DEBOUNCE_MS = 2_000 // ponytail: fixo; vira setting se alguém precisar.

/** Histórico persistido no diretório do perfil (userData): carga no primeiro uso, gravação com debounce. */
export function createJobHistoryStore(deps: {
  storageDir: string
  getSettings: () => SchedulerSettings
  now?: () => number
}) {
  const now = deps.now ?? Date.now
  let history: JobHistory = {}
  let loaded: Promise<void> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const file = (): string => join(deps.storageDir, deps.getSettings().historyFile)

  const ensureLoaded = (): Promise<void> => {
    loaded ??= loadHistory(file()).then((h) => {
      history = pruneHistory({ ...h, ...history }, now(), deps.getSettings())
    })
    return loaded
  }
  const save = (): Promise<void> => saveHistory(file(), history)

  return {
    /** Chame no start para o primeiro plano já ter histórico. */
    load: ensureLoaded,
    /** Leitura síncrona do que já foi carregado (vazio antes de load()). */
    get: (): JobHistory => history,
    async record(m: FinishedRunMetrics): Promise<void> {
      await ensureLoaded()
      const sig = computeSignature(m.command, m.cwd)
      history = recordRun(
        history,
        {
          key: sig.key,
          kind: sig.kind,
          durationMs: m.durationMs,
          peakMemoryBytes: m.peakMemoryBytes,
          cpu: m.cpu,
          nowMs: now()
        },
        deps.getSettings()
      )
      if (!timer) {
        timer = setTimeout(() => {
          timer = null
          void save().catch(() => {})
        }, SAVE_DEBOUNCE_MS)
        timer.unref?.()
      }
    },
    async flush(): Promise<void> {
      if (timer) {
        clearTimeout(timer)
        timer = null
        await save()
      }
    }
  }
}
