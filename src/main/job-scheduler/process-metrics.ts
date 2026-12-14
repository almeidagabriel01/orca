// Pico de memória/CPU da árvore de processos de um job, a partir de `ps -eo pid=,ppid=,rss=,pcpu=`.
export type PsRow = { pid: number; ppid: number; rssKb: number; cpu: number }

export const PS_ARGS = ['-eo', 'pid=,ppid=,rss=,pcpu=']

/** macOS: troca o RSS pelo phys_footprint (o número do Monitor de Atividade; conta comprimida e swap). */
export function withFootprints(
  rows: PsRow[],
  footprints: ReadonlyMap<number, number> | null
): PsRow[] {
  return rows.map((row) => {
    const bytes = footprints?.get(row.pid)
    return bytes === undefined ? row : { ...row, rssKb: Math.round(bytes / 1024) }
  })
}

export function parsePs(text: string): PsRow[] {
  const rows: PsRow[] = []
  for (const line of text.split('\n')) {
    const [pid, ppid, rssKb, cpu] = line.trim().split(/\s+/).map(Number)
    if ([pid, ppid, rssKb, cpu].every(Number.isFinite)) {
      rows.push({ pid, ppid, rssKb, cpu })
    }
  }
  return rows
}

/** Soma raiz + descendentes; cpu em % de um núcleo. */
export function treeUsage(rows: PsRow[], rootPid: number): { memoryBytes: number; cpu: number } {
  const children = new Map<number, PsRow[]>()
  for (const row of rows) {
    children.set(row.ppid, [...(children.get(row.ppid) ?? []), row])
  }
  const byPid = new Map(rows.map((row) => [row.pid, row]))
  const stack = [byPid.get(rootPid)].filter((row): row is PsRow => row !== undefined)
  const seen = new Set<number>()
  let rssKb = 0
  let cpu = 0
  while (stack.length > 0) {
    const row = stack.pop()!
    if (seen.has(row.pid)) {
      continue
    }
    seen.add(row.pid)
    rssKb += row.rssKb
    cpu += row.cpu
    stack.push(...(children.get(row.pid) ?? []))
  }
  return { memoryBytes: rssKb * 1024, cpu }
}

/** Guarda o maior valor visto e a média de CPU das amostras. */
export function createPeakTracker() {
  let peakMemoryBytes = 0
  let peakCpu = 0
  let cpuSum = 0
  let samples = 0
  return {
    add(usage: { memoryBytes: number; cpu: number }): void {
      peakMemoryBytes = Math.max(peakMemoryBytes, usage.memoryBytes)
      peakCpu = Math.max(peakCpu, usage.cpu)
      cpuSum += usage.cpu
      samples += 1
    },
    result: () => ({ peakMemoryBytes, peakCpu, meanCpu: samples ? cpuSum / samples : 0 })
  }
}
