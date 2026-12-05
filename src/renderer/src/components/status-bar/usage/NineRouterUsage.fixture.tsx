import {
  NINE_ROUTER_UNREACHABLE,
  type NineRouterAccount
} from '../../../../../shared/nine-router/nine-router-contract'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { NineRouterAccountsCard } from './NineRouterAccountsCard'
import { NineRouterAccountsChip, NineRouterUsageView } from './NineRouterUsageChip'

export const active = defineFixture({
  width: 420,
  render: () => (
    <div className="flex items-center gap-3 text-[11px]">
      <NineRouterUsageView
        usage={{
          reachable: true,
          accounts: [],
          maxUtilization: null,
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
      <NineRouterUsageView usage={NINE_ROUTER_UNREACHABLE} />
    </div>
  )
})

const window = (
  usedPercent: number,
  resetAt: string
): { usedPercent: number; resetAt: string } => ({
  usedPercent,
  resetAt
})

const ACCOUNTS = [
  {
    id: 'a',
    provider: 'claude',
    label: 'GapsGames',
    window5h: window(12, '2026-12-05T12:09:00Z'),
    window7d: window(72, '2026-12-09T02:59:00Z'),
    activeAgents: 2,
    status: 'ok'
  },
  {
    id: 'b',
    provider: 'claude',
    label: 'Beyond',
    window5h: window(2, '2026-12-05T15:09:00Z'),
    window7d: window(94, '2026-12-09T10:59:00Z'),
    activeAgents: 0,
    status: 'evitado'
  },
  {
    id: 'c',
    provider: 'claude',
    label: 'ProOps',
    window5h: null,
    window7d: window(100, '2026-12-05T11:59:00Z'),
    activeAgents: 0,
    status: 'limitado'
  },
  {
    id: 'd',
    provider: 'codex',
    label: 'GapsGames Codex',
    window5h: null,
    window7d: null,
    activeAgents: 0,
    status: 'ok'
  }
] satisfies NineRouterAccount[]

export const accounts = defineFixture({
  width: 460,
  render: () => (
    <div className="rounded-md border bg-popover p-2.5 text-popover-foreground">
      <NineRouterAccountsCard
        now={Date.parse('2026-12-05T10:00:00Z')}
        maxUtilization={75}
        accounts={ACCOUNTS}
      />
    </div>
  )
})

export const chipOpen = defineFixture({
  width: 480,
  render: () => (
    <div className="flex h-[280px] items-end text-[11px]">
      <NineRouterAccountsChip
        open
        usage={{ reachable: true, providers: [], accounts: ACCOUNTS, maxUtilization: 75 }}
      />
    </div>
  )
})
