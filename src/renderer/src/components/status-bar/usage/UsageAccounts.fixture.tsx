import { defineFixture } from '../../../component-fixtures/component-fixture'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import { buildUsageRowChips, type UsageAccountEntry } from '../composition/status-bar-usage-chips'
import { ProviderSegment } from './StatusBarProviderSegment'
import { UsageOverflowChip } from './usage-overflow-chip'
import { UsageRosterPanel } from './UsageRosterPanel'
import { StatusBarSecondaryPoolToggles } from '@/components/settings/appearance/StatusBarSecondaryPoolToggles'
import { ProviderDetailsMenu } from './ProviderDetailsMenu'
import { UsageUnitLabel } from './usage-unit-label'

const NOW = Date.now()
const HOUR = 60 * 60_000
const DAY = 24 * HOUR

function win(usedPercent: number, windowMinutes: number, resetsInMs: number): RateLimitWindow {
  return { usedPercent, windowMinutes, resetsAt: NOW + resetsInMs, resetDescription: null }
}

function reading(
  provider: ProviderRateLimits['provider'],
  fields: Partial<ProviderRateLimits>
): ProviderRateLimits {
  return {
    provider,
    session: null,
    weekly: null,
    updatedAt: NOW,
    error: null,
    status: 'ok',
    ...fields
  }
}

const claudeWork = reading('claude', {
  planType: 'max_20x',
  session: win(7, 300, 3 * HOUR + 46 * 60_000),
  weekly: win(41, 10_080, 5 * DAY + 10 * HOUR),
  fableWeekly: win(0, 10_080, 5 * DAY + 10 * HOUR)
})
const claudeSide = reading('claude', {
  planType: 'max_5x',
  session: win(0, 300, 4 * HOUR),
  weekly: win(78, 10_080, 2 * DAY + 9 * HOUR),
  fableWeekly: win(92, 10_080, 2 * DAY + 9 * HOUR)
})
const codexAlpha = reading('codex', {
  planType: 'pro',
  session: win(18, 300, 2 * HOUR),
  weekly: win(33, 10_080, 6 * DAY)
})
const codexBeta = reading('codex', {
  planType: 'plus',
  session: win(64, 300, HOUR),
  weekly: win(12, 10_080, 3 * DAY)
})
const agyWork = reading('antigravity', {
  session: win(12, 300, 4 * HOUR + 15 * 60_000),
  weekly: win(28, 10_080, 4 * DAY + 6 * HOUR),
  buckets: [
    {
      name: 'Gemini · Weekly',
      group: 'Gemini',
      windowName: 'Weekly',
      ...win(28, 10_080, 4 * DAY + 6 * HOUR)
    },
    {
      name: 'Gemini · 5h',
      group: 'Gemini',
      windowName: '5h',
      ...win(12, 300, 4 * HOUR + 15 * 60_000)
    },
    {
      name: 'Claude/GPT · Weekly',
      group: 'Claude/GPT',
      windowName: 'Weekly',
      ...win(9, 10_080, 4 * DAY + 6 * HOUR)
    },
    {
      name: 'Claude/GPT · 5h',
      group: 'Claude/GPT',
      windowName: '5h',
      ...win(0, 300, 4 * HOUR + 15 * 60_000)
    }
  ]
})
const agyPersonal = reading('antigravity', {
  session: win(45, 300, 2 * HOUR + 10 * 60_000),
  weekly: win(62, 10_080, 2 * DAY + 3 * HOUR),
  buckets: [
    {
      name: 'Gemini · 5h',
      group: 'Gemini',
      windowName: '5h',
      ...win(45, 300, 2 * HOUR + 10 * 60_000)
    },
    {
      name: 'Gemini · Weekly',
      group: 'Gemini',
      windowName: 'Weekly',
      ...win(62, 10_080, 2 * DAY + 3 * HOUR)
    }
  ]
})
const grok = reading('grok', { weekly: win(39, 10_080, 6 * DAY) })

// Two Claude, two Codex, and two Antigravity accounts, plus a single-login provider.
const CHIPS = buildUsageRowChips({
  providers: [claudeWork, codexAlpha, agyWork, grok],
  accounts: 'all',
  accountsByProvider: {
    claude: [
      {
        key: 'work',
        selected: true,
        reading: null,
        name: { displayName: 'Work', email: 'me@work.dev' }
      },
      { key: 'side', selected: false, reading: claudeSide, name: { email: 'gabriel@side.dev' } }
    ],
    codex: [
      { key: 'alpha', selected: true, reading: null, name: { email: 'dev@alpha.io' } },
      { key: 'beta', selected: false, reading: codexBeta, name: { email: 'dev@beta.io' } },
      { key: 'gamma', selected: false, reading: null, name: { email: 'ops@gamma.io' } }
    ] satisfies UsageAccountEntry[],
    antigravity: [
      {
        key: 'agy-work',
        selected: true,
        reading: null,
        name: { displayName: 'Work', email: 'gabriel@work.dev' }
      },
      {
        key: 'agy-personal',
        selected: false,
        reading: agyPersonal,
        name: { email: 'gabriel@personal.dev' }
      }
    ]
  }
})

const noop = (): void => {}

function Bar({
  mode,
  compact = false,
  shown = CHIPS.length
}: {
  mode: StatusBarUsageMode
  compact?: boolean
  shown?: number
}) {
  return (
    <div className="flex h-[22px] items-center gap-3 whitespace-nowrap border-t border-border bg-sidebar px-2 text-xs">
      <UsageUnitLabel display="used" />
      {CHIPS.slice(0, shown).map((chip) => (
        <ProviderSegment
          key={chip.id}
          p={chip.p}
          accountLabel={chip.accountLabel}
          selected={chip.selected}
          compact={compact}
          display="used"
          mode={mode}
        />
      ))}
      {shown < CHIPS.length ? (
        <UsageOverflowChip hidden={CHIPS.slice(shown)} chipCount={CHIPS.length} display="used" />
      ) : null}
    </div>
  )
}

export const statusBar = defineFixture({
  width: 1240,
  render: () => (
    <div className="flex flex-col gap-2 bg-background p-3 text-xs text-muted-foreground">
      <span>Detailed</span>
      <Bar mode="verbose" />
      <span>Detailed, narrow</span>
      <Bar mode="verbose" compact />
      <span>Compact</span>
      <Bar mode="compact" compact />
      <span>Narrow: the rest folds into +N</span>
      <Bar mode="verbose" compact shown={3} />
    </div>
  )
})

const vpsAgyGrouped: ProviderRateLimits = {
  provider: 'antigravity',
  session: null,
  weekly: null,
  buckets: [
    {
      name: 'Gemini 5h',
      group: 'Gemini',
      usedPercent: 32,
      windowMinutes: 300,
      resetsAt: Date.now() + 49 * 60_000,
      resetDescription: null
    },
    {
      name: 'Gemini wk',
      group: 'Gemini',
      usedPercent: 84,
      windowMinutes: 10_080,
      resetsAt: Date.now() + (5 * 24 + 11) * 3_600_000,
      resetDescription: null
    },
    {
      name: 'Claude/GPT 5h',
      group: 'Claude/GPT',
      usedPercent: 0,
      windowMinutes: 300,
      resetsAt: Date.now() + 5 * 3_600_000,
      resetDescription: null
    },
    {
      name: 'Claude/GPT wk',
      group: 'Claude/GPT',
      usedPercent: 50,
      windowMinutes: 10_080,
      resetsAt: Date.now() + 3 * 24 * 3_600_000,
      resetDescription: null
    }
  ],
  updatedAt: Date.now(),
  error: null,
  status: 'ok'
}

export const vpsSingleAntigravityWorking = defineFixture({
  width: 1240,
  render: () => {
    const workingSession = [
      {
        key: 'chat:vps-agy-1',
        provider: 'antigravity' as const,
        account: { kind: 'selected' as const },
        state: 'working' as const,
        title: 'VPS worker',
        workspaceId: 'ws-vps',
        since: Date.now() - 120_000,
        open: { kind: 'chat' as const, workspaceId: 'ws-vps', sessionId: 'vps-agy-1' }
      }
    ]
    return (
      <div className="flex flex-col gap-3 bg-background p-3 text-xs text-muted-foreground">
        <span>Status bar — Both (with Fable + Claude/GPT enabled)</span>
        <div className="flex h-[22px] items-center gap-3 whitespace-nowrap border-t border-border bg-sidebar px-2 text-xs">
          <UsageUnitLabel display="used" />
          <ProviderSegment
            p={claudeWork}
            accountLabel="Beyond"
            selected
            display="used"
            mode="verbose"
            windows="both"
            showFable
          />
          <ProviderSegment
            p={vpsAgyGrouped}
            accountLabel="gabriel"
            selected
            display="used"
            mode="verbose"
            windows="both"
            showAntigravityClaudeGpt
            sessions={workingSession}
          />
        </div>
        <span>Status bar — Weekly only (with Fable + Claude/GPT enabled)</span>
        <div className="flex h-[22px] items-center gap-3 whitespace-nowrap border-t border-border bg-sidebar px-2 text-xs">
          <UsageUnitLabel display="used" />
          <ProviderSegment
            p={claudeWork}
            accountLabel="Beyond"
            selected
            display="used"
            mode="verbose"
            windows="weekly"
            showFable
          />
          <ProviderSegment
            p={vpsAgyGrouped}
            accountLabel="gabriel"
            selected
            display="used"
            mode="verbose"
            windows="weekly"
            showAntigravityClaudeGpt
            sessions={workingSession}
          />
        </div>
        <span>Settings — Secondary pool toggles</span>
        <div className="w-[520px] rounded-md border border-border bg-card p-3">
          <StatusBarSecondaryPoolToggles />
        </div>
        <span>Usage menu with Both / Session / Weekly control</span>
        <div className="h-[520px]">
          <DropdownMenu defaultOpen modal={false}>
            <DropdownMenuTrigger>Usage</DropdownMenuTrigger>
            <DropdownMenuContent align="start" variant="picker" className="w-[440px]">
              <UsageRosterPanel
                providers={[claudeWork, vpsAgyGrouped]}
                accountRows={[
                  { id: 'claude', p: claudeWork, accountLabel: 'Beyond', selected: true },
                  { id: 'antigravity', p: vpsAgyGrouped, accountLabel: 'gabriel', selected: true }
                ]}
                display="used"
                statusBarUsageMode="verbose"
                onStatusBarUsageModeChange={noop}
                usageAccounts="all"
                onUsageAccountsChange={noop}
                usageWindows="both"
                onUsageWindowsChange={noop}
                isRefreshing={false}
                onRefresh={noop}
                onOpenProvider={noop}
                onSignIn={noop}
                canSignIn={() => false}
                onManageAccounts={noop}
                onUsageDetails={noop}
                sessionsForRow={(entry) =>
                  entry.p.provider === 'antigravity' ? workingSession : []
                }
              />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    )
  }
})

function popover(mode: StatusBarUsageMode) {
  return defineFixture({
    width: 480,
    store: { statusBarUsageMode: mode, statusBarUsageAccounts: 'all' },
    render: () => (
      <div className="h-[620px] bg-background p-3">
        <DropdownMenu defaultOpen modal={false}>
          <DropdownMenuTrigger>Usage</DropdownMenuTrigger>
          <DropdownMenuContent align="start" variant="picker" className="w-[440px]">
            <UsageRosterPanel
              providers={[claudeWork, codexAlpha, agyWork, grok]}
              accountRows={CHIPS}
              display="used"
              statusBarUsageMode={mode}
              onStatusBarUsageModeChange={noop}
              usageAccounts="all"
              onUsageAccountsChange={noop}
              usageOrder={
                mode === 'verbose'
                  ? [
                      'claude:work',
                      'claude:side',
                      'grok',
                      'codex:alpha',
                      'codex:beta',
                      'codex:gamma',
                      'antigravity:agy-work',
                      'antigravity:agy-personal'
                    ]
                  : []
              }
              onUsageOrderChange={noop}
              isRefreshing={false}
              onRefresh={noop}
              onOpenProvider={noop}
              onSignIn={noop}
              canSignIn={() => false}
              onManageAccounts={noop}
              onUsageDetails={noop}
              renderRow={(p, row, entry) => (
                <ProviderDetailsMenu
                  provider={p}
                  asSubmenu
                  triggerContent={row}
                  variant="account"
                  accountLabel={entry.accountLabel}
                  ariaLabel="Open usage details"
                />
              )}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    )
  })
}

export const popoverDetailed = popover('verbose')
export const popoverCompact = popover('compact')
