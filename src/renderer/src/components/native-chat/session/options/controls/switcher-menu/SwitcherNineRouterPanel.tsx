import { Check } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslate } from '@/i18n/use-translate'
import { getProviderDisplayName } from '#shared/agent-usage/display/usage-provider-windows'
import type { NineRouterControl } from './nine-router-control-context'

const percent = (value: number | null): string => (value === null ? '—' : `${Math.round(value)}%`)

/** 9router picking the model: no list, only how its accounts are used. */
export function SwitcherNineRouterPanel({
  status,
  setStrategy,
  setAccountActive
}: NineRouterControl): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      data-switcher-panel="models"
      className="scrollbar-sleek flex min-w-0 flex-1 shrink-0 flex-col gap-2 p-1.5 @lg:overflow-y-auto"
    >
      <div className="rounded-lg border border-foreground/16 p-2.5 shadow-xs">
        <div className="flex items-center gap-2 text-sm font-medium">
          {t('components.native-chat.nineRouter.automatic', 'Automatic')}
          <Check className="ml-auto size-3.5 shrink-0" aria-hidden />
        </div>
        <p className="text-xs text-muted-foreground">
          {t(
            'components.native-chat.nineRouter.automaticHint',
            '9router picks the model and effort.'
          )}
        </p>
      </div>
      <ToggleGroup
        data-switcher-line
        type="single"
        variant="segmented-card"
        value={status.strategy}
        // Why resent: the router reports "spread" before anyone chose it, so pressing it must still
        // save it. Radix sends '' for the pressed item.
        onValueChange={(value) =>
          setStrategy(value === 'spread' || value === 'drain' ? value : status.strategy)
        }
        aria-label={t('components.native-chat.nineRouter.strategy', 'Account use')}
      >
        <ToggleGroupItem value="spread" className="h-auto py-1 text-xs whitespace-normal">
          {t('components.native-chat.nineRouter.spread', 'Split across accounts')}
        </ToggleGroupItem>
        <ToggleGroupItem value="drain" className="h-auto py-1 text-xs whitespace-normal">
          {t('components.native-chat.nineRouter.drain', 'Use one until it runs out')}
        </ToggleGroupItem>
      </ToggleGroup>
      <ul className="flex flex-col">
        {status.accounts.map((account) => {
          // Why: a provider with every account off has nowhere to send its messages.
          const lastActive =
            account.active &&
            !status.accounts.some(
              (other) =>
                other.id !== account.id && other.provider === account.provider && other.active
            )
          return (
            <li
              key={account.id}
              data-switcher-line
              className="flex items-center gap-2 px-1.5 py-1.5"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm">{account.name}</span>
                <span className="truncate text-xs text-muted-foreground tabular-nums">
                  {[
                    account.provider === 'github'
                      ? 'GitHub'
                      : getProviderDisplayName(account.provider),
                    t(
                      'components.status-bar.usage.nineRouter.windows',
                      '5h {{short}} · 7d {{long}}',
                      {
                        short: percent(account.usage5h),
                        long: percent(account.usage7d)
                      }
                    )
                  ].join(' · ')}
                </span>
              </span>
              <Switch
                size="compact"
                checked={account.active}
                disabled={lastActive}
                title={
                  lastActive
                    ? t(
                        'components.native-chat.nineRouter.lastActive',
                        'This is the only account on for this provider.'
                      )
                    : undefined
                }
                onCheckedChange={(active) => setAccountActive(account.id, active)}
                aria-label={account.name}
              />
            </li>
          )
        })}
      </ul>
      <p className="px-1.5 text-xs text-muted-foreground">
        {t(
          'components.native-chat.nineRouter.serverWide',
          'Applies to every agent on the 9router.'
        )}
      </p>
    </div>
  )
}
