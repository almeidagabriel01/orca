// Carga inicial: importa uma vez o history.jsonl do vps-heavy (segundos e MB; comandos já redigidos pela assinatura).
import type { SchedulerSettings } from '../../shared/job-scheduler/job-scheduler-types'
import { pruneHistory, recordRun, type JobHistory } from './job-history'
import { normalizeCommand } from './job-signature'

type Row = {
  t: number
  k: string
  proj: string
  memMB: number
  cpu: number
  durationS: number
  rc: number
}

const SEED_ROWS = 2_000 // ponytail: só as últimas linhas; o histórico guarda poucas amostras por comando.

function parse(line: string): Row | null {
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: every field read from the parsed row is checked right below.
    const r = JSON.parse(line) as Row
    // `kind` (rc 75, hold): evento do script, não execução.
    return !('kind' in r) &&
      typeof r.k === 'string' &&
      typeof r.proj === 'string' &&
      [r.t, r.memMB, r.cpu, r.durationS, r.rc].every((n) => Number.isFinite(n))
      ? r
      : null
  } catch {
    return null
  }
}

export function seedFromVpsHeavy(
  history: JobHistory,
  jsonl: string,
  s: SchedulerSettings,
  nowMs: number
): JobHistory {
  // Poda por linha custaria um stringify do histórico inteiro; poda só no fim.
  const noPrune = {
    ...s,
    historyMaxEntries: Number.MAX_SAFE_INTEGER,
    historyMaxBytes: Number.MAX_SAFE_INTEGER,
    historyExpireDays: Number.MAX_SAFE_INTEGER
  }
  let seeded: JobHistory = {}
  for (const line of jsonl.split('\n').slice(-SEED_ROWS)) {
    const r = parse(line)
    const command = r && normalizeCommand(r.k)
    if (!r || !command) {
      continue
    }
    seeded = recordRun(
      seeded,
      {
        key: `${r.proj}::${command}`,
        kind: command.split(' ')[0]!,
        host: 'vps',
        ok: r.rc === 0,
        durationMs: r.durationS * 1000,
        peakMemoryBytes: r.memMB * 1024 ** 2,
        cpu: r.cpu,
        nowMs: r.t * 1000
      },
      noPrune
    )
  }
  // O que a fila já mediu vale mais que o importado.
  return pruneHistory({ ...seeded, ...history }, nowMs, s)
}
