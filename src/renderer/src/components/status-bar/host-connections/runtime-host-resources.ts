import type {
  AppMemory,
  ChatAgentMemory,
  HeavyCommandQueue,
  HostMemory,
  MemorySnapshot,
  OutsideOrcaProcessGroup,
  SessionMemory,
  UsageValues,
  WorktreeMemory
} from '../../../../../shared/diagnostics/process-stats-types'
import { isPlainRecord } from '../../../../../shared/validation/plain-record'
import { isCpuCoreShortfall } from '../../../../../shared/diagnostics/cpu-core-shortfall'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { parseHeavyCommandQueue } from './heavy-command-queue-parse'
import { parseOutsideOrcaGroups } from './outside-orca-parse'
import { finiteNumber, isRecord } from './host-snapshot-value-guards'

export type UsedOfTotal = { used: number; total: number }

export type HostCpuCores = {
  used: number
  /** The machine's core count. */
  cores: number
  /** What really is there: cores, or fewer when the host measures a shortfall. */
  total: number
  /** used of total, a whole number from 0 to 100. */
  percent: number
  short: boolean
}

/** Whole-machine numbers; each is null when the host does not report it. */
export type HostMachineTotals = {
  /** Busy share of all cores, 0-100. */
  cpuPercent: number | null
  cpuCores: number | null
  /** The CPU read in cores; absent on older hosts, which keep the percentage. */
  hostCores?: HostCpuCores
  memory: UsedOfTotal | null
  /** total 0 means the host has no swap. */
  swap: UsedOfTotal | null
  disk: UsedOfTotal | null
  /** 1, 5 and 15 minute averages. */
  loadAverage: [number, number, number] | null
  /** What runs outside Orca; null when the host does not report it. */
  outsideOrca: OutsideOrcaProcessGroup[] | null
  /** Heavy groups the queue did not start; null when the host does not report them. */
  outsideQueue?: OutsideOrcaProcessGroup[] | null
  /** The host's vps-heavy queue; null when it has none. */
  heavyQueue: HeavyCommandQueue | null
}

export type RuntimeHostResourceResult =
  | { status: 'sampled'; snapshot: MemorySnapshot }
  // An unanswered server is unverifiable, not idle.
  | { status: 'unreachable' }
  | { status: 'update-required' }

export type RuntimeHostResourceCall = (environmentId: string) => Promise<unknown>

/** Paired servers that host at least one of this client's projects or folder workspaces. */
export function collectRuntimeResourceEnvironmentIds(
  hostIds: Iterable<string | null | undefined>
): string[] {
  const environmentIds = new Set<string>()
  for (const hostId of hostIds) {
    const parsed = parseExecutionHostId(hostId)
    if (parsed?.kind === 'runtime') {
      environmentIds.add(parsed.environmentId)
    }
  }
  return [...environmentIds].sort()
}

/** Null when the reply arrives after the asking view stopped wanting it, so it is never parsed. */
export async function readRuntimeHostResources(
  environmentId: string,
  call: RuntimeHostResourceCall,
  isWanted: () => boolean = () => true
): Promise<RuntimeHostResourceResult | null> {
  try {
    const reply = await call(environmentId)
    if (!isWanted()) {
      return null
    }
    const snapshot = parseRuntimeHostSnapshot(reply)
    return snapshot ? { status: 'sampled', snapshot } : { status: 'update-required' }
  } catch (error) {
    return hasErrorCode(error, 'method_not_found')
      ? { status: 'update-required' }
      : { status: 'unreachable' }
  }
}

export function hasErrorCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code
}

function usedOfTotal(used: unknown, total: unknown, allowEmpty = false): UsedOfTotal | null {
  const u = finiteNumber(used)
  const t = finiteNumber(total)
  if (u === null || t === null || u < 0 || u > t || (allowEmpty ? t < 0 : t <= 0)) {
    return null
  }
  return { used: u, total: t }
}

// Why per field: servers older than a field omit it, and that field alone must read as unknown.
export function parseHostMachineTotals(value: unknown): HostMachineTotals {
  const host = isRecord(value) ? value : {}
  const cpuPercent = finiteNumber(host.cpuUsagePercent)
  const cpuCores = finiteNumber(host.cpuCoreCount)
  const load = Array.isArray(host.loadAverage) ? host.loadAverage.map(finiteNumber) : []
  const cores = cpuCores !== null && Number.isInteger(cpuCores) && cpuCores > 0 ? cpuCores : null
  const percent = cpuPercent !== null && cpuPercent >= 0 && cpuPercent <= 100 ? cpuPercent : null
  const hostCores = parseHostCpuCores(host.cpuDelivery, cores, percent)
  return {
    cpuPercent: percent,
    cpuCores: cores,
    ...(hostCores ? { hostCores } : {}),
    memory: usedOfTotal(host.usedMemory, host.totalMemory),
    swap: usedOfTotal(host.swapUsed, host.swapTotal, true),
    disk: usedOfTotal(host.diskUsed, host.diskTotal),
    loadAverage: isLoadAverage(load) ? load : null,
    outsideOrca: parseOutsideOrcaGroups(host.outsideOrca),
    outsideQueue: parseOutsideOrcaGroups(host.outsideQueue),
    heavyQueue: parseHeavyCommandQueue(host.heavyQueue)
  }
}

// Why null differs from absent: a host with no delivered-core measure still knows its busy cores.
function parseHostCpuCores(
  value: unknown,
  cores: number | null,
  percent: number | null
): HostCpuCores | null {
  if (cores === null) {
    return null
  }
  if (value === null) {
    return percent === null
      ? null
      : {
          used: (percent / 100) * cores,
          cores,
          total: cores,
          percent: Math.round(percent),
          short: false
        }
  }
  if (!isRecord(value)) {
    return null
  }
  const used = finiteNumber(value.used)
  const delivered = finiteNumber(value.delivered)
  // Why > 0: a host that answers has cores; zero is a broken reading.
  if (used === null || delivered === null || delivered <= 0 || delivered > cores) {
    return null
  }
  if (used < 0 || used > delivered) {
    return null
  }
  // Why the threshold: without it the total would flicker between 11.8 and 12.
  const total = isCpuCoreShortfall(delivered, cores) ? delivered : cores
  return {
    used,
    cores,
    total,
    percent: Math.round((used / total) * 100),
    short: value.short === true
  }
}

function isLoadAverage(load: (number | null)[]): load is [number, number, number] {
  return load.length === 3 && load.every((n) => n !== null && n >= 0)
}

function parseUsage(value: unknown): UsageValues | null {
  const cpu = isPlainRecord(value) ? finiteNumber(value.cpu) : null
  const memory = isPlainRecord(value) ? finiteNumber(value.memory) : null
  return cpu === null || memory === null ? null : { cpu, memory }
}

const NO_USAGE: UsageValues = { cpu: 0, memory: 0 }

function parseApp(value: unknown): AppMemory | null {
  const total = parseUsage(value)
  if (!isPlainRecord(value) || !total) {
    return null
  }
  return {
    ...total,
    main: parseUsage(value.main) ?? NO_USAGE,
    renderer: parseUsage(value.renderer) ?? NO_USAGE,
    other: parseUsage(value.other) ?? NO_USAGE,
    history: []
  }
}

/** One server's whole sample; teammates stay out since their terminals can't be ended from here. */
export function parseRuntimeHostSnapshot(value: unknown): MemorySnapshot | null {
  const app = isPlainRecord(value) ? parseApp(value.app) : null
  const totalMemory =
    isPlainRecord(value) && isPlainRecord(value.host) ? finiteNumber(value.host.totalMemory) : null
  const worktrees = app && totalMemory !== null ? parseSnapshotWorktrees(value) : null
  if (!isPlainRecord(value) || !worktrees || !app || totalMemory === null) {
    return null
  }
  const unattributed = finiteNumber(value.unattributedTerminalCount) ?? 0
  const agentProcesses = parseUsage(value.agentProcesses)
  const browserProcesses = parseUsage(value.browserProcesses)
  const totalPrivateMemory = finiteNumber(value.totalPrivateMemory)
  return {
    app,
    worktrees,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: totalMemory is validated above and is the only host field the popover reads.
    host: { ...(value.host as HostMemory), totalMemory },
    processMemoryMetric:
      value.processMemoryMetric === 'working-set' || value.processMemoryMetric === 'footprint'
        ? value.processMemoryMetric
        : 'rss',
    totalCpu: finiteNumber(value.totalCpu) ?? 0,
    totalMemory: finiteNumber(value.totalMemory) ?? 0,
    collectedAt: finiteNumber(value.collectedAt) ?? 0,
    ...(unattributed > 0 ? { unattributedTerminalCount: Math.floor(unattributed) } : {}),
    ...(agentProcesses ? { agentProcesses } : {}),
    ...(browserProcesses ? { browserProcesses } : {}),
    ...(value.processCommitMetric === 'private-bytes' && totalPrivateMemory !== null
      ? { processCommitMetric: 'private-bytes' as const, totalPrivateMemory }
      : {})
  }
}

function parseChat(value: unknown): ChatAgentMemory[] {
  const usage = parseUsage(value)
  if (
    !isPlainRecord(value) ||
    !usage ||
    typeof value.agentSessionId !== 'string' ||
    typeof value.agent !== 'string'
  ) {
    return []
  }
  return [
    {
      ...usage,
      agentSessionId: value.agentSessionId,
      agent: value.agent,
      name: typeof value.name === 'string' ? value.name : null
    }
  ]
}

// Independently updated servers may send mixed shapes; keep valid rows and reject malformed data.
function parseSnapshotWorktrees(value: unknown): WorktreeMemory[] | null {
  if (!isPlainRecord(value) || !Array.isArray(value.worktrees)) {
    return null
  }
  const worktrees: WorktreeMemory[] = []
  for (const row of value.worktrees) {
    const cpu = isPlainRecord(row) ? finiteNumber(row.cpu) : null
    const memory = isPlainRecord(row) ? finiteNumber(row.memory) : null
    if (
      !isPlainRecord(row) ||
      typeof row.worktreeId !== 'string' ||
      typeof row.repoId !== 'string' ||
      cpu === null ||
      memory === null
    ) {
      continue
    }
    worktrees.push({
      worktreeId: row.worktreeId,
      worktreeName: typeof row.worktreeName === 'string' ? row.worktreeName : row.worktreeId,
      repoId: row.repoId,
      repoName: typeof row.repoName === 'string' ? row.repoName : row.repoId,
      cpu,
      memory,
      sessions: Array.isArray(row.sessions) ? row.sessions.flatMap(parseSessionMemory) : [],
      ...(Array.isArray(row.chats) && row.chats.length > 0
        ? { chats: row.chats.flatMap(parseChat) }
        : {}),
      history: Array.isArray(row.history)
        ? row.history.flatMap((sample) => finiteNumber(sample) ?? [])
        : []
    })
  }
  return worktrees
}

function parseSessionMemory(value: unknown): SessionMemory[] {
  if (!isPlainRecord(value) || typeof value.sessionId !== 'string') {
    return []
  }
  const cpu = finiteNumber(value.cpu)
  const memory = finiteNumber(value.memory)
  if (cpu === null || memory === null) {
    return []
  }
  return [
    {
      sessionId: value.sessionId,
      paneKey: typeof value.paneKey === 'string' ? value.paneKey : null,
      pid: finiteNumber(value.pid) ?? 0,
      cpu,
      memory
    }
  ]
}
