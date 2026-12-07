import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  FailureCause,
  HostId,
  PinnedSignature,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import {
  isPinnedByEnvFailure,
  loadHistory,
  pruneHistory,
  recordRun,
  saveHistory,
  type JobHistory
} from './job-history'
import { computeSignature } from './job-signature'

export type FinishedRunMetrics = {
  command: string
  cwd: string
  host: HostId
  ok: boolean
  failureCause?: FailureCause
  durationMs: number
  peakMemoryBytes: number
  cpu: number
}

const SAVE_DEBOUNCE_MS = 2_000 // ponytail: sem flush no quit; perde no máximo 2s de estatística.
const DAY_MS = 86_400_000

/** Histórico persistido no diretório do perfil (userData): carga no primeiro uso, gravação com debounce. */
export function createJobHistoryStore(deps: {
  storageDir: () => string
  getSettings: () => SchedulerSettings
  now?: () => number
}) {
  const now = deps.now ?? Date.now
  let history: JobHistory = {}
  let loaded: Promise<void> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const ensureLoaded = (): Promise<void> => {
    loaded ??= loadHistory(join(deps.storageDir(), deps.getSettings().historyFile)).then((h) => {
      history = pruneHistory(h, now(), deps.getSettings())
    })
    return loaded
  }
  const save = async (): Promise<void> => {
    await mkdir(deps.storageDir(), { recursive: true })
    await saveHistory(join(deps.storageDir(), deps.getSettings().historyFile), history)
  }
  const scheduleSave = (): void => {
    timer ??= setTimeout(() => {
      timer = null
      void save().catch(() => {})
    }, SAVE_DEBOUNCE_MS)
    timer.unref?.()
  }

  return {
    async load(): Promise<JobHistory> {
      await ensureLoaded()
      return history
    },
    /** Leitura síncrona do que já foi carregado (vazio antes de load()). */
    get: (): JobHistory => history,
    async record(m: FinishedRunMetrics): Promise<JobHistory> {
      await ensureLoaded()
      const { key, kind } = computeSignature(m.command, m.cwd)
      const { command: _command, cwd: _cwd, ...run } = m
      history = recordRun(history, { ...run, key, kind, nowMs: now() }, deps.getSettings())
      scheduleSave()
      return history
    },
    /** Assinaturas presas na VPS por falha de ambiente no Mac. */
    listPinned(): PinnedSignature[] {
      const s = deps.getSettings()
      return Object.values(history).flatMap((e) => {
        const mac = e.hosts?.mac
        if (!mac || !isPinnedByEnvFailure(mac, s, now())) {
          return []
        }
        const since = mac.lastEnvFailureMs!
        return [
          {
            signature: e.key,
            label: e.key.slice(e.key.indexOf('::') + 2),
            reason: mac.lastFailureCause ?? 'host-env',
            since,
            expiresAt: since + s.macEnvFailureExpireDays * DAY_MS
          }
        ]
      })
    },
    async releasePinned(signature: string): Promise<boolean> {
      await ensureLoaded()
      const entry = history[signature]
      const mac = entry?.hosts?.mac
      if (!entry || !mac || mac.lastEnvFailureMs === null) {
        return false
      }
      history = {
        ...history,
        [signature]: {
          ...entry,
          hosts: { ...entry.hosts, mac: { ...mac, lastEnvFailureMs: null } }
        }
      }
      scheduleSave()
      return true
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

export type JobHistoryStore = ReturnType<typeof createJobHistoryStore>
