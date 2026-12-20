import type {
  UsageValues,
  WorktreeMemory
} from '../../../../../../shared/diagnostics/process-stats-types'
import type { PtyListedSession } from '../../../../../../shared/terminal/pty/lifecycle/pty-listed-session'
import {
  parseHostMachineTotals,
  type HostMachineTotals
} from '../../host-connections/runtime-host-resources'
import { isAgentSessionSample, type PaneActivityReader } from './resource-owner-split'

export type ResourceHostCounts = { terminals: number; agents: number; commands: number }

/** One machine's own numbers; hosts are never summed since each may measure memory differently. */
export type ResourceHostSummary = {
  id: string
  label: string
  isLocal: boolean
  /** Orca's own processes on that host; null when the host does not report them. */
  orca: UsageValues | null
  /** The whole machine; null when the host could not be sampled. */
  machine: HostMachineTotals | null
  /** Null when the host could not be sampled; problem says why. */
  counts: ResourceHostCounts | null
  problem: ResourceHostProblem | null
}

type DaemonSessionFacts = Pick<PtyListedSession, 'id' | 'paneKey' | 'agentOwnership'>

function countHostSessions(
  worktrees: readonly WorktreeMemory[],
  daemonById: ReadonlyMap<string, DaemonSessionFacts>,
  panes: PaneActivityReader
): ResourceHostCounts {
  const counts = { terminals: 0, agents: 0, commands: 0 }
  for (const worktree of worktrees) {
    for (const session of worktree.sessions) {
      counts.terminals++
      const daemon = daemonById.get(session.sessionId)
      const paneKey = session.paneKey ?? daemon?.paneKey ?? null
      if (isAgentSessionSample(session, daemon, panes)) {
        counts.agents++
      } else if (paneKey !== null && panes.isRunningCommand(paneKey)) {
        counts.commands++
      }
    }
  }
  return counts
}

/** The shown machine's card: Orca's own usage, whole-machine totals and session counts. */
export function buildResourceHostSummary({
  id,
  label,
  isLocal,
  snapshot,
  daemonSessions,
  panes
}: {
  id: string
  label: string
  isLocal: boolean
  snapshot: { app: UsageValues; worktrees: readonly WorktreeMemory[]; host: unknown }
  daemonSessions: readonly DaemonSessionFacts[]
  panes: PaneActivityReader
}): ResourceHostSummary {
  return {
    id,
    label,
    isLocal,
    orca: { cpu: snapshot.app.cpu, memory: snapshot.app.memory },
    machine: parseHostMachineTotals(snapshot.host),
    counts: countHostSessions(
      snapshot.worktrees,
      new Map(daemonSessions.map((session) => [session.id, session])),
      panes
    ),
    problem: null
  }
}

export type ResourceHostProblem = 'unreachable' | 'update-required'

/** A machine with no sample: its header, and its problem when there is one. */
export function unsampledHostSummary(
  id: string,
  label: string,
  problem: ResourceHostProblem | null
): ResourceHostSummary {
  return { id, label, isLocal: id === 'local', orca: null, machine: null, counts: null, problem }
}

/** Fixed order, whatever is chosen; `pending` holds the chosen machine's place beside others. */
export function orderHostCards(
  order: readonly string[],
  chosen: readonly ResourceHostSummary[],
  pending: ResourceHostSummary | null,
  others: readonly ResourceHostSummary[]
): ResourceHostSummary[] {
  const held = pending && others.length > 0 ? [pending] : []
  const byId = new Map([...others, ...held, ...chosen].map((host) => [host.id, host]))
  return order.flatMap((id) => byId.get(id) ?? [])
}
