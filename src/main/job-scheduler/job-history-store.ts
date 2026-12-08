import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { freemem, homedir } from 'node:os'
import { join } from 'node:path'
import type {
  FailureCause,
  HostCapacity,
  HostId,
  JobRecord,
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
import {
  noteFinishedRun,
  stepConcurrency,
  type ConcurrencyLimits,
  type ConcurrencyState
} from './job-concurrency'
import { seedFromVpsHeavy } from './job-history-seed'
import { learnedBoost } from './job-priority'
import { computeSignature } from './job-signature'

export type FinishedRunMetrics = {
  command: string
  cwd: string
  host: HostId
  ok: boolean
  failureCause?: FailureCause
  /** 137/143 numa falha = morte por memória. Cancelamento do usuário não deve ser registrado. */
  exitCode?: number
  durationMs: number
  peakMemoryBytes: number
  cpu: number
}

const SAVE_DEBOUNCE_MS = 2_000 // ponytail: sem flush no quit; perde no máximo 2s de estatística.
const DAY_MS = 86_400_000

/** Histórico persistido no diretório do perfil (userData): carga no primeiro uso, gravação com debounce. */
export type QueueFeedback = 'top' | 'up' | 'down' | 'bottom' | 'run-now'
const FEEDBACK_STEP: Record<QueueFeedback, number> = {
  'run-now': 2,
  top: 1.5,
  up: 1,
  down: -1,
  bottom: -1.5
}

/** Estado que não é histórico: máximos aprendidos e se a carga inicial já rodou. */
type SidecarState = { seeded?: boolean; concurrency?: ConcurrencyState }

export function createJobHistoryStore(deps: {
  storageDir: () => string
  getSettings: () => SchedulerSettings
  now?: () => number
  freeMemory?: () => number
}) {
  const now = deps.now ?? Date.now
  let history: JobHistory = {}
  let loaded: Promise<void> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  let side: SidecarState = {}
  const path = (suffix = ''): string =>
    join(deps.storageDir(), `${deps.getSettings().historyFile}${suffix}`)

  const seed = async (): Promise<void> => {
    const from = deps.getSettings().seedHistoryPath.replace(/^~(?=\/)/, homedir())
    const text = from ? await readFile(from, 'utf8').catch(() => null) : null
    if (text !== null) {
      history = seedFromVpsHeavy(history, text, deps.getSettings(), now())
      side.seeded = true
      scheduleSave()
    }
  }
  const ensureLoaded = (): Promise<void> => {
    loaded ??= (async () => {
      history = pruneHistory(await loadHistory(path()), now(), deps.getSettings())
      side = await readFile(path('.state'), 'utf8')
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: our own sidecar file; unknown fields are ignored and missing ones defaulted.
        .then((t) => (JSON.parse(t) ?? {}) as SidecarState)
        .catch(() => ({}))
      if (!side.seeded) {
        await seed()
      }
    })()
    return loaded
  }
  const save = async (): Promise<void> => {
    await mkdir(deps.storageDir(), { recursive: true })
    await saveHistory(path(), history)
    await writeFile(path('.state.tmp'), JSON.stringify(side))
    await rename(path('.state.tmp'), path('.state'))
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
      const settings = deps.getSettings()
      const { command: _command, cwd: _cwd, exitCode, ...run } = m
      // 143 também é `stop`/cancelamento: só conta como falta de memória com a memória apertada. Contar
      // sempre prendia o máximo automático no piso (cada parada cortava pela metade e segurava 10 min).
      const tight = (deps.freeMemory ?? freemem)() < settings.memoryReserveBytes[m.host] * 2
      const outOfMemory =
        !m.ok &&
        (m.failureCause === 'out-of-memory' || exitCode === 137 || (exitCode === 143 && tight))
      const prev = history[key]
      const learned =
        m.ok && prev && prev.durationsMs.length >= settings.confidenceMediumSamples
          ? m.durationMs / Math.max(1, prev.emaMs)
          : null
      side.concurrency = noteFinishedRun(
        side.concurrency ?? {},
        m.host,
        { outOfMemory, slowdown: learned },
        settings,
        now()
      )
      history = recordRun(
        history,
        {
          ...run,
          ...(outOfMemory ? { failureCause: 'out-of-memory' as const } : {}),
          key,
          kind,
          nowMs: now()
        },
        settings
      )
      scheduleSave()
      return history
    },
    /** Passo do máximo dinâmico; passe o retorno como `limits` de planJobs. */
    tune(
      capacities: HostCapacity[],
      jobs: JobRecord[],
      settings: SchedulerSettings = deps.getSettings()
    ): ConcurrencyLimits {
      if (!settings.autoConcurrency) {
        return {}
      }
      const before = JSON.stringify(side.concurrency)
      for (const cap of capacities) {
        side.concurrency = stepConcurrency(
          side.concurrency ?? {},
          cap,
          jobs,
          history,
          settings,
          now()
        )
      }
      if (loaded && JSON.stringify(side.concurrency) !== before) {
        scheduleSave()
      }
      return Object.fromEntries(
        Object.entries(side.concurrency ?? {}).map(([host, c]) => [host, c.limit])
      )
    },
    /** O usuário reordenou ou mandou rodar agora. */
    async feedback(command: string, cwd: string, action: QueueFeedback): Promise<void> {
      await ensureLoaded()
      const settings = deps.getSettings()
      const { key, kind } = computeSignature(command, cwd)
      const entry = history[key] ?? {
        key,
        kind,
        durationsMs: [],
        emaMs: 0,
        peakMemoryBytes: 0,
        meanCpu: 0,
        lastSeenMs: now()
      }
      const max = settings.learnedBoostMax
      const boost = learnedBoost(entry, settings, now()) + FEEDBACK_STEP[action]
      history = {
        ...history,
        [key]: { ...entry, boost: Math.max(-max, Math.min(max, boost)), boostAtMs: now() }
      }
      scheduleSave()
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
