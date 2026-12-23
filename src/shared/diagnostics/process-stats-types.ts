import type { HostDecision } from '../job-scheduler/job-scheduler-types'
import type { HeavyQueuePeer } from './heavy-job-move-types'

export type StatsSummary = {
  totalAgentsSpawned: number
  totalPRsCreated: number
  totalAgentTimeMs: number
  // Sourced from aggregates, not the event log, so it survives event trimming.
  firstEventAt: number | null // timestamp of first-ever event, for "tracking since..."
}

/** cpu is percent of a single core — can exceed 100 on multi-core. memory is in bytes. */
export type UsageValues = {
  cpu: number
  memory: number
  /** Separate committed bytes, never a replacement for memory; absent means unknown, not zero. */
  privateMemory?: number
}

/** `footprint` is macOS phys_footprint (Activity Monitor's Memory): private pages plus GPU memory, shared pages excluded. */
export type ProcessMemoryMetric = 'rss' | 'working-set' | 'footprint'

/** Windows private commit charge (PageFileUsage/Private Bytes) includes paged-out memory, unlike working set.
 * It can reveal paging pressure even as resident memory shrinks. Unix snapshots omit this metric. */
export type ProcessCommitMetric = 'private-bytes'

export type HostAvailableMemorySource = 'memory-pressure' | 'proc-meminfo' | 'free-memory'

/** The top-level cpu/memory are the sum of main + renderer + other. */
export type AppMemory = UsageValues & {
  main: UsageValues
  renderer: UsageValues
  other: UsageValues
  /** Oldest-first memory samples (bytes) for the whole Orca app; empty before the first snapshot. */
  history: number[]
}

export type SessionMemory = UsageValues & {
  sessionId: string
  paneKey: string | null
  pid: number
  /** A teammate's terminal's name, which this computer's tabs don't hold; absent for every other. */
  label?: string
}

/** A chat agent's process tree (its CLI and the processes running under it), in its workspace. */
export type ChatAgentMemory = Pick<UsageValues, 'cpu' | 'memory'> & {
  agentSessionId: string
  /** Agent id such as `claude`; clients name it. */
  agent: string
  /** The conversation's name; null until it has one. */
  name: string | null
}

/** The top-level cpu/memory are the sum of sessions and chats. */
export type WorktreeMemory = UsageValues & {
  worktreeId: string
  worktreeName: string
  repoId: string
  repoName: string
  sessions: SessionMemory[]
  /** Absent from older hosts. */
  chats?: ChatAgentMemory[]
  /** Oldest-first memory samples (bytes) for this worktree's tracked subtrees. */
  history: number[]
}

/** A teammate's terminals and chats running on this computer in a shared workspace, one per teammate.
 *  Ids are opaque: a teammate's own workspace key never leaves main. */
export type TeammateMemory = UsageValues & {
  /** The teammate's Orca account. */
  teammateId: string
  /** As their share row names them (name, else email). */
  name: string
  /** `sessionId` is an opaque handle `pty:kill` accepts; `paneKey` is always null. */
  sessions: SessionMemory[]
  chats?: ChatAgentMemory[]
  history: number[]
}

export type CpuCoreDelivery = {
  used: number
  delivered: number
  /** True after a sustained shortfall against cpuCoreCount. */
  short: boolean
}

export type HostMemory = {
  totalMemory: number
  /** Immediately free memory reported by Node's host API. */
  freeMemory: number
  /** Memory available without material pressure, or freeMemory when unavailable. */
  availableMemory: number
  availableMemorySource: HostAvailableMemorySource
  /** totalMemory - availableMemory. */
  usedMemory: number
  memoryUsagePercent: number
  cpuCoreCount: number
  loadAverage1m: number
  // Whole-machine totals below; absent means unknown (older hosts, unsupported platforms, first sample).
  /** Busy share of all cores since the previous snapshot, 0-100. */
  cpuUsagePercent?: number
  /** Cores in use and cores the machine really gets; null on a host with no procfs to count from. */
  cpuDelivery?: CpuCoreDelivery | null
  swapTotal?: number
  swapUsed?: number
  /** Volume holding the home directory; used counts reserved blocks, like df's Use%. */
  diskTotal?: number
  diskUsed?: number
  /** 1, 5 and 15 minute load averages; absent on Windows. */
  loadAverage?: number[]
  /** Top groups by CPU and by memory outside Orca, the queue and outsideQueue; absent on Windows and older hosts. */
  outsideOrca?: OutsideOrcaProcessGroup[]
  /** Heavy groups outside Orca that the queue did not start, the OS's own left out; absent on Windows and older hosts. */
  outsideQueue?: OutsideOrcaProcessGroup[]
  /** The vps-heavy command queue; absent on hosts without one, on Windows and on older hosts. */
  heavyQueue?: HeavyCommandQueue
}

/** Just the counts of a host's vps-heavy queue, cheap enough for the status bar to poll. */
export type HeavyQueueCounts = {
  slots: number
  running: number
  waiting: number
}

/** Commands waiting for or holding one of the host's vps-heavy slots. */
export type HeavyCommandQueue = {
  /** Host epoch ms of the read; job times compare with it, never with the reader's clock. */
  readAt: number
  slots: number
  /** True when `slots` comes from the host's hardware, not a chosen number; absent from older scripts. */
  slotsAuto?: boolean
  /** True when the host can reorder, start, cancel and resize through diagnostics.heavyQueueAction. */
  controls: boolean
  /** True when the host's script can also stop a running job; absent from older hosts. */
  canStop?: boolean
  /** Hostname the host's script reports; absent from older scripts. */
  hostname?: string | null
  /** ssh peers the host's script can move jobs to; absent from older scripts. */
  peers?: HeavyQueuePeer[]
  /** True when the host's script can move a job to a peer (`move-host`). */
  canMoveHost?: boolean
  /** What the script's admission sees now; absent from older scripts. */
  capacity?: HeavyQueueCapacity | null
  /** Projects the script puts first (`priority set`); absent from older scripts. */
  priorityProjects?: HeavyPriorityProject[]
  jobs: HeavyCommandJob[]
}

export type HeavyPriorityProject = {
  name: string
  /** Host epoch ms the priority ends; null while it has no end. */
  until: number | null
  /** While it has jobs, the script pauses everything else but deploys and releases. */
  pauseOthers: boolean
}

export type HeavyQueueCapacity = {
  memAvailMB: number
  marginMB: number
  reservedMB: number
  /** Cores busy now, against maxCpu cores the queue lets heavy work use. */
  cpuBusy: number
  ncpu: number
  maxCpu: number
  cap: number
}

/** What the script learned the command uses; samples 0 means a default guess. cpu is in cores. */
export type HeavyJobEstimate = {
  p50S?: number
  p90S?: number
  memMB: number
  cpu: number
  durationS: number
  samples: number
}

export const HEAVY_JOB_WAIT_CODES = [
  'memory',
  'cpu',
  'cap',
  'exclusive',
  'group',
  'order',
  'strict',
  'dedupe',
  'lock'
] as const

/** Why a waiting job has not started; pid names the dedupe leader. */
export type HeavyJobWait = {
  code: (typeof HEAVY_JOB_WAIT_CODES)[number]
  needMB?: number
  /** Basename of the external lock file a `lock` wait is held by. */
  path?: string
  freeMB?: number
  load?: number
  maxLoad?: number
  pid?: number
}

export type HeavyCommandJob = {
  pid: number
  /** moved: this host's wrapper relays the job running on a peer; it holds no slot. */
  status: 'running' | 'waiting' | 'moved'
  /** null while waiting and in an extra slot. */
  slot: number | null
  /** 1-based place among the waiting; null while running or when the host does not order its queue. */
  position: number | null
  /** Waits in the host's order, so it can move and start now; direct flock users and older waiters cannot. */
  ordered: boolean
  /** Holds the lock through `flock` directly, outside the queue's order. */
  direct: boolean
  /** Started now in a temporary slot beyond the host's slots. */
  extra: boolean
  /** Host epoch ms. */
  queuedAt: number
  /** Host epoch ms; null while waiting and for commands that hold the lock through `flock` directly. */
  startedAt: number | null
  cwd: string
  command: string
  /** The command's argv; absent from older scripts, which cannot move the job. */
  argv?: string[]
  /** The script's group for the job; null when it has none. */
  group?: string | null
  /** Hostname of the host that moved the job here; null for jobs started here. */
  movedFrom?: string | null
  /** The peer now running this job; set on status moved. */
  movedTo?: HeavyJobMovedTo | null
  /** The Orca workspace holding cwd on that host; absent when none does. */
  workspace?: HeavyCommandWorkspace
  /** A slot held for another process (a CI runner job): its tree is the job's work; the job pid has no children. */
  watch?: number
  hold?: boolean
  /** Host epoch ms the overload brake froze this job at; absent while it runs. */
  pausedAt?: number
  /** Why the brake paused it (signals that were high). */
  pauseWhy?: string
  /** What the paused job still holds: resident MB, MB pushed to swap, frozen containers. */
  frozen?: { memMB: number; swapMB: number; containers: number }
  /** Stopped from outside the queue (kill -STOP, a freezer script): it keeps its memory and its slot. */
  extStopped?: boolean
  /** Who paused it: the brake, the owner (pause), or an outside kill -STOP. */
  pausedBy?: 'freio' | 'dono' | 'externo' | 'prioridade'
  /** The project whose priority moves this job ahead in the queue. */
  projectPriority?: string
  /** What the job's tree uses now, cpu as percent of one core; absent where the host does not measure it. */
  cpu?: number
  memory?: number
  estimate?: HeavyJobEstimate | null
  /** Set while waiting. */
  wait?: HeavyJobWait | null
  /** The script's own words for the wait, shown only without a known wait code. */
  reason?: string | null
  /** Waiting: seconds until it should start; running: seconds until it should finish. */
  etaS?: number | null
  /** What the native planner decided for this job; absent while only the script decides. */
  scheduler?: HeavyJobScheduling
  /** Running with no CPU for a long while. */
  idle?: boolean
  /** Running: false when it takes one of the script's capped slots; true for fast lane, short, extra, idle, waiting on a lock. Absent from older scripts. */
  light?: boolean
  /** Waiting: id of the Orca lease the wrapper already saw granted; the script itself still holds it. */
  grantedLease?: string
  /** Waiting to reuse the result of this pid's identical command. */
  dedupeOf?: number | null
}

/** The native queue's decision for one job (host, why, how sure the time estimate is). */
export type HeavyJobScheduling = {
  host: 'vps' | 'mac'
  /** Short reason in the user's language, as the planner wrote it. */
  reason: string
  confidence: 'low' | 'medium' | 'high'
  /** history = learned from past runs; the others are configured defaults. */
  source: 'history' | 'kind-default' | 'global-default'
  hostDecision?: HostDecision
}

export type HeavyJobMovedTo = {
  peer: string
  alias: string
  hostname: string | null
}

export type HeavyCommandWorkspace = {
  worktreeId: string
  worktreeName: string
  repoName: string
}

/** Processes folded by macOS app bundle, Linux container, or command name; cpu is percent of one core. */
export type OutsideOrcaProcessGroup = {
  name: string
  kind: 'app' | 'container' | 'command' | 'kernel'
  cpu: number
  memory: number
  processCount: number
  /** Booted devices, for the iOS Simulator group. */
  devices?: number
  /** Tool that launched the group when it is another process, e.g. "lighthouse" for Chrome. */
  launcher?: string
  /** outsideQueue groups: the Orca workspace holding the group's cwd (or its parent's); absent when none does. */
  workspace?: HeavyCommandWorkspace
  /** outsideQueue groups: last segment of that cwd when no workspace holds it; absent for / and the home directory. */
  folder?: string
}

/** One process under a session; command, cwd and startedAt are null where the host cannot read them. */
export type SessionProcess = {
  pid: number
  ppid: number
  /** Percent of one core. */
  cpu: number
  memory: number
  command: string | null
  cwd: string | null
  /** Host epoch ms; compare with collectedAt, never with the reader's clock. */
  startedAt: number | null
}

/** A session's process tree, read on request from the host's latest sweep. */
export type SessionProcessTree = {
  sessionId: string
  rootPid: number
  collectedAt: number
  processes: SessionProcess[]
}

export type MemorySnapshot = {
  app: AppMemory
  worktrees: WorktreeMemory[]
  /** Registered terminals omitted from the totals because their PID is unknown. Older hosts omit this field. */
  unattributedTerminalCount?: number
  /** Every agent process outside terminals, including the chats listed under worktrees; absent from older hosts. */
  agentProcesses?: UsageValues
  /** Teammates' usage on this computer, counted in no worktree, app or agentProcesses figure; absent
   *  when no teammate has anything running here. */
  teammates?: TeammateMemory[]
  /** Embedded browser renderer processes (local/remote/SSH tabs, offscreen pages, popups, extensions); absent when none run or on older hosts. */
  browserProcesses?: UsageValues
  host: HostMemory
  /** Per-process byte metric used by app, session, worktree, history, and totalMemory values. */
  processMemoryMetric: ProcessMemoryMetric
  /** Committed-byte metric; absent on older hosts or unsupported captures means unknown, never zero. */
  processCommitMetric?: ProcessCommitMetric
  /** Sum of app + browser processes + agent processes + all tracked worktree sessions + teammates. Percent of a single core, so may exceed 100 on multi-core machines. */
  totalCpu: number
  /** Sum of per-process samples. With rss/working-set, shared pages may repeat, so this can exceed host.totalMemory. */
  totalMemory: number
  /** App, browser-process, agent-process and tracked-worktree committed bytes, present exactly with processCommitMetric; exceeding physical RAM is meaningful. */
  totalPrivateMemory?: number
  collectedAt: number
}
