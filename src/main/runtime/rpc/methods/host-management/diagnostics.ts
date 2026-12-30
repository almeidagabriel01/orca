import { DiagnosticsMemoryParams } from '../../../../../shared/rpc-contract/host-management/diagnostics-memory-params'
import { defineMethod } from '../../core'
import { readHostLoad } from '../../../../memory/host-load'
import { toPairedMemoryReply } from '../../../../memory/memory-snapshot-paired-reply'
import type { RpcResultByMethod } from '#shared/rpc-contract/rpc-result-by-method'
import {
  DiagnosticsHeavyJobMoveSourceParams,
  DiagnosticsHeavyJobTargetParams,
  DiagnosticsHeavyQueueActionParams,
  DiagnosticsHeavyQueueCountsParams,
  DiagnosticsProcessTreeParams
} from '#shared/rpc-contract/diagnostics-params'
import { collectSessionProcessTree } from '../../../../memory/session-process-tree'
import { readHeavyQueueCounts } from '../../../../job-scheduler/host-heavy-queue-counts'
import { runHeavyQueueAction } from '../../../../job-scheduler/host-heavy-command-queue-actions'
import { collectHeavyCommandQueue } from '../../../../job-scheduler/native-queue-rows'
import {
  checkHeavyJobTarget,
  createHeavyJobMoveDeps,
  describeHeavyJobForMove,
  localRepos
} from '../../../../job-scheduler/host-heavy-job-move'

export const DIAGNOSTICS_METHODS = [
  defineMethod({
    name: 'diagnostics.hostLoad',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    params: null,
    handler: (): Promise<RpcResultByMethod['diagnostics.hostLoad']> => readHostLoad()
  }),
  defineMethod({
    name: 'diagnostics.memory',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    params: DiagnosticsMemoryParams,
    handler: async (
      params,
      { runtime, caller }
    ): Promise<RpcResultByMethod['diagnostics.memory']> => {
      const snapshot = await runtime.parts.host.getMemorySnapshot()
      if (caller?.kind === 'local-cli' || caller?.kind === 'desktop') {
        return snapshot
      }
      // Paired machines get terminals only unless they opt in with includeAgents: true.
      return toPairedMemoryReply(snapshot, { includeAgents: params.includeAgents === true })
    }
  }),
  defineMethod({
    name: 'diagnostics.processTree',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: DiagnosticsProcessTreeParams,
    handler: async ({ sessionId }, { runtime }) =>
      collectSessionProcessTree(sessionId, () => runtime.parts.host.getMemorySnapshot())
  }),
  defineMethod({
    name: 'diagnostics.heavyQueueCounts',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: DiagnosticsHeavyQueueCountsParams,
    handler: async () => ({ counts: await readHeavyQueueCounts() })
  }),
  defineMethod({
    name: 'diagnostics.heavyQueueAction',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: DiagnosticsHeavyQueueActionParams,
    handler: async (action) => {
      await runHeavyQueueAction(action)
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'diagnostics.heavyQueue',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: null,
    handler: async (_params, { runtime }) =>
      collectHeavyCommandQueue(runtime.parts.host.requireStore())
  }),
  defineMethod({
    name: 'diagnostics.heavyJobMoveSource',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: DiagnosticsHeavyJobMoveSourceParams,
    handler: async ({ pid }, { runtime }) =>
      describeHeavyJobForMove(
        pid,
        createHeavyJobMoveDeps(() => localRepos(runtime.parts.host.requireStore().getRepos()))
      )
  }),
  defineMethod({
    name: 'diagnostics.heavyJobTargetCheck',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: DiagnosticsHeavyJobTargetParams,
    handler: async (request, { runtime }) =>
      checkHeavyJobTarget(
        request,
        createHeavyJobMoveDeps(() => localRepos(runtime.parts.host.requireStore().getRepos()))
      )
  })
]
