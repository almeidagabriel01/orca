import React from 'react'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import type {
  HeavyCommandJob,
  HeavyCommandQueue
} from '../../../../../../shared/diagnostics/process-stats-types'
import { HostHeavyQueue } from './resource-usage-heavy-queue'
import type { QueueOffloadOverride } from './resource-heavy-queue-offload'

const NOW = 1_795_450_000_000
const MIN = 60_000

const job = (pid: number, fields: Partial<HeavyCommandJob>): HeavyCommandJob => ({
  pid,
  status: 'waiting',
  slot: null,
  position: null,
  ordered: true,
  direct: false,
  extra: false,
  queuedAt: NOW - MIN,
  startedAt: null,
  cwd: '/home/dev/orca/workspaces/orca/hydra',
  command: 'pnpm test',
  ...fields
})

const est = (durationS: number, samples: number) => ({
  memMB: 2_400,
  cpu: 2.5,
  durationS,
  samples
})

// Planner output with per-job host, hostDecision origin, reason and estimate source.
const queue: HeavyCommandQueue = {
  readAt: NOW,
  slots: 2,
  controls: true,
  jobs: [
    job(1, {
      status: 'running',
      ordered: false,
      slot: 1,
      queuedAt: NOW - 9 * MIN,
      startedAt: NOW - 8 * MIN,
      etaS: 150,
      estimate: est(630, 14),
      scheduler: {
        host: 'vps',
        source: 'history',
        confidence: 'high',
        reason: 'Pinned to the VPS: release build',
        hostDecision: { source: 'manual', macSuccesses: 0, macFailures: 0 }
      },
      command: 'pnpm build:release'
    }),
    job(2, {
      status: 'running',
      ordered: false,
      slot: 2,
      queuedAt: NOW - 3 * MIN,
      startedAt: NOW - 2 * MIN,
      etaS: 70,
      estimate: est(190, 6),
      scheduler: {
        host: 'mac',
        source: 'history',
        confidence: 'medium',
        reason: 'Mac succeeded 6/6 times and is free',
        hostDecision: { source: 'learned', macSuccesses: 6, macFailures: 0 }
      },
      command: 'pnpm vitest run src/main/memory'
    }),
    job(3, {
      position: 1,
      etaS: 150,
      estimate: est(240, 2),
      scheduler: {
        host: 'mac',
        source: 'history',
        confidence: 'low',
        reason: 'Testing on the Mac to learn if it works there',
        hostDecision: { source: 'exploration', macSuccesses: 0, macFailures: 0 }
      },
      command: 'pnpm typecheck:node'
    }),
    job(4, {
      position: 2,
      etaS: 390,
      estimate: est(180, 0),
      scheduler: {
        host: 'vps',
        source: 'kind-default',
        confidence: 'low',
        reason: 'First run: keeping on the VPS by initial heuristic',
        hostDecision: { source: 'heuristic', macSuccesses: 0, macFailures: 0 }
      },
      command: 'pnpm lint --fix'
    })
  ]
}

const Queue = ({ offload }: { offload: QueueOffloadOverride }): React.JSX.Element => (
  <div className="overflow-hidden rounded-lg border border-border">
    <HostHeavyQueue hostId="env-vps" label="vps" queue={queue} offloadOverride={offload} />
  </div>
)

export const scheduler = defineFixture({
  width: 512,
  render: () => <Queue offload={{ enabled: true, macReachable: true }} />
})

export const narrowScheduler = defineFixture({
  width: 352,
  render: () => <Queue offload={{ enabled: false, macReachable: false }} />
})
