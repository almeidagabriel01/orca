import { defineFixture } from '../../../component-fixtures/component-fixture'
import { NineRouterUsageView } from './NineRouterUsageChip'

export const active = defineFixture({
  width: 420,
  render: () => (
    <div className="flex items-center gap-3 text-[11px]">
      <NineRouterUsageView
        usage={{
          reachable: true,
          providers: [
            {
              provider: 'claude',
              name: 'claude',
              used: 15_000,
              limit: null,
              resetsAt: null
            },
            {
              provider: 'codex',
              name: 'codex',
              used: 200,
              limit: null,
              resetsAt: '2099-01-01T00:00:00Z'
            }
          ]
        }}
      />
    </div>
  )
})

export const unreachable = defineFixture({
  width: 420,
  render: () => (
    <div className="flex items-center gap-3 text-[11px]">
      <NineRouterUsageView usage={{ reachable: false, providers: [] }} />
    </div>
  )
})
