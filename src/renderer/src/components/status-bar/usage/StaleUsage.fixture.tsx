import { defineFixture } from '../../../component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { UsageRosterPanel } from './UsageRosterPanel'

const HOUR = 3_600_000

function account(failed: boolean): ProviderRateLimits {
  const weekly = failed ? 100 : 2
  return {
    provider: 'claude',
    status: failed ? 'error' : 'ok',
    session: null,
    weekly: {
      usedPercent: weekly,
      windowMinutes: 10080,
      resetsAt: Date.now() + 49 * HOUR,
      resetDescription: null
    },
    updatedAt: Date.now() - (failed ? 22 * HOUR : 0),
    error: failed ? 'Claude usage updates the next time Claude runs.' : null,
    ...(failed ? { usageMetadata: { failureKind: 'stale-token' as const } } : {})
  }
}

function StaleUsagePopover({ failed }: { failed: boolean }): React.JSX.Element {
  void setRendererUiLanguage('pt')
  const noop = (): void => {}
  return (
    <DropdownMenu open modal={false}>
      <DropdownMenuTrigger asChild>
        <span className="sr-only">Usage</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[360px] p-0">
        <UsageRosterPanel
          providers={[account(failed)]}
          display="used"
          statusBarUsageMode="verbose"
          isRefreshing={false}
          onStatusBarUsageModeChange={noop}
          onRefresh={noop}
          onOpenProvider={noop}
          onSignIn={noop}
          canSignIn={() => false}
          onManageAccounts={noop}
          onUsageDetails={noop}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export const stale = defineFixture({
  width: 420,
  render: () => (
    <div className="min-h-[260px] p-4">
      <StaleUsagePopover failed />
    </div>
  )
})
