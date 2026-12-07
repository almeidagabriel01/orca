import React from 'react'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import type {
  HeavyCommandJob,
  HeavyCommandQueue
} from '../../../../../../shared/diagnostics/process-stats-types'
import { HostHeavyQueue } from './resource-usage-heavy-queue'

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

// Planner output with the native queue's per-job host, reason and estimate source.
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
        reason: 'Pinned to the VPS: release build'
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
      estimate: est(190, 5),
      scheduler: {
        host: 'mac',
        source: 'history',
        confidence: 'medium',
        reason: 'Mac is free and the command is allowed there'
      },
      command: 'pnpm vitest run src/main/memory'
    }),
    job(3, {
      position: 1,
      etaS: 150,
      estimate: est(240, 9),
      scheduler: {
        host: 'vps',
        source: 'history',
        confidence: 'high',
        reason: 'Next on the VPS when a slot frees up'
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
        reason: 'Never ran before: using the pnpm default'
      },
      command: 'pnpm lint --fix'
    })
  ]
}

const Queue = (): React.JSX.Element => (
  <div className="overflow-hidden rounded-lg border border-border">
    <HostHeavyQueue hostId="env-vps" label="vps" queue={queue} />
  </div>
)

export const scheduler = defineFixture({ width: 512, render: () => <Queue /> })
export const narrowScheduler = defineFixture({
  width: 352,
  render: () => <Queue />
})
