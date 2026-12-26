import { Check } from 'lucide-react'
import { AccountDefaultBadge } from '@/components/status-bar/accounts/AccountSwitchRowItem'
import { STRONG_USAGE_TRACK_CLASS } from '@/components/status-bar/usage/usage-health-tone'
import { UsageBar, UsageValue } from '@/components/status-bar/usage/usage-meter'
import { TONE } from '@/components/status-bar/usage/usage-pace-caption'
import { useUsageColorRule } from '@/components/status-bar/usage/use-usage-color-rule'
import { NineRouterIcon } from '@/components/agent/icons/NineRouterIcon'
import { cn } from '@/lib/class-names'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { getUsageSeverity } from '../../../../../../../../shared/agent-usage/pace/usage-pace'
import { normalizeUsagePercentageDisplay } from '../../../../../../../../shared/agent-usage/display/usage-percentage-display'
import type {
  SwitchRow,
  SwitchRowUsage
} from '../../../../composer/controls/native-chat-agent-switch-rows'

export const SWITCHER_ROW_CLASS =
  'rounded-lg text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset'

export function SwitcherUsageBar({
  usage,
  className
}: {
  usage: SwitchRowUsage
  className?: string
}): React.JSX.Element {
  const display = normalizeUsagePercentageDisplay(useAppStoreKey('usagePercentageDisplay'))
  const calm = getUsageSeverity(usage.usedPercent, useUsageColorRule()) === 'calm'
  return (
    <UsageBar
      // Stronger than the shared calm fill, which fades on a selected row.
      {...(calm ? { fillClassName: 'bg-foreground/55' } : {})}
      usedPercent={usage.usedPercent}
      display={display}
      trackClassName={STRONG_USAGE_TRACK_CLASS}
      className={cn('h-1', className)}
    />
  )
}

/** The percent, or when a spent account is back. */
export function SwitcherUsageValue({ usage }: { usage: SwitchRowUsage }): React.JSX.Element {
  const display = normalizeUsagePercentageDisplay(useAppStoreKey('usagePercentageDisplay'))
  return usage.limit ? (
    <span className={cn('shrink-0 text-xs whitespace-nowrap', TONE.red)}>{usage.limit}</span>
  ) : (
    <UsageValue
      usedPercent={usage.usedPercent}
      display={display}
      className="shrink-0 text-right text-xs font-normal! text-muted-foreground"
    />
  )
}

/** One account, on the columns its list sets: check, name over its bar, percent over its window. */
export function SwitcherAccountRow({
  row,
  detail,
  current,
  choosable,
  switching,
  onPick
}: {
  row: SwitchRow
  /** Tells apart accounts that share a name. */
  detail?: string
  current: boolean
  choosable: boolean
  switching: boolean
  onPick: () => void
}): React.JSX.Element {
  const { usage } = row
  // The list says it once for every Antigravity row.
  const about = [usage?.text, row.agySelect ? null : row.description].filter(Boolean).join(' · ')
  const off = !choosable || row.disabled || switching
  return (
    <button
      type="button"
      role="radio"
      aria-checked={current}
      // Not `disabled`: the row keeps keyboard focus while it switches or stays locked.
      aria-disabled={off || undefined}
      aria-description={about || undefined}
      title={row.agySelect ? undefined : row.description}
      data-switcher-row=""
      tabIndex={current ? 0 : -1}
      className={cn(
        SWITCHER_ROW_CLASS,
        'col-span-full grid [&_[data-slot=badge]]:border-foreground/16 grid-cols-subgrid px-2 py-1.5 @max-lg:py-1',
        current ? 'bg-foreground/9' : !off && 'hover:bg-foreground/6',
        off ? 'cursor-default' : 'cursor-pointer'
      )}
      // Keep focus, and typing, in the search.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => !off && onPick()}
    >
      <span className="flex h-5 items-center justify-center">
        {current ? <Check className="size-3.5" aria-hidden /> : null}
      </span>
      <span className="col-span-2 flex min-w-0 items-center gap-1.5">
        {row.nineRouter ? <NineRouterIcon size={14} className="shrink-0" /> : null}
        <span
          className={cn(
            'truncate',
            current && 'font-medium',
            row.disabled && 'text-muted-foreground'
          )}
        >
          {row.label}
        </span>
        {row.isDefault ? <AccountDefaultBadge /> : null}
        {detail ? (
          <span className="min-w-0 truncate text-xs text-muted-foreground">{detail}</span>
        ) : null}
        {usage ? (
          <span aria-hidden className="ml-auto flex shrink-0 pl-1.5">
            <SwitcherUsageValue usage={usage} />
          </span>
        ) : null}
      </span>
      {usage ? (
        <>
          <SwitcherUsageBar usage={usage} className="col-start-2 self-center" />
          <span aria-hidden className="text-right text-2xs leading-3 text-muted-foreground">
            {usage.window}
          </span>
        </>
      ) : null}
    </button>
  )
}
