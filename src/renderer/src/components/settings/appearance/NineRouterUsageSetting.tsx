import type React from 'react'
import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { NINE_ROUTER_BASE_URL } from '../../../../../shared/nine-router/nine-router-contract'
import {
  DEFAULT_NINE_ROUTER_REFRESH_SECONDS,
  MAX_NINE_ROUTER_REFRESH_SECONDS,
  MIN_NINE_ROUTER_REFRESH_SECONDS,
  resolveNineRouterBaseUrl
} from '../../../../../shared/nine-router/nine-router-settings'
import { Input } from '../../ui/input'
import { NumberField, SettingsRow, SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getNineRouterUsageEntry } from './appearance-usage-percentage-search'

/** Where the status bar reads 9router limits from, and how often. Limits themselves live in 9router. */
export function NineRouterUsageSetting({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}): React.JSX.Element {
  const t = useTranslate()
  const entry = getNineRouterUsageEntry()
  const stored = settings.nineRouterBaseUrl ?? ''
  const [draft, setDraft] = useState(stored)
  const [prevStored, setPrevStored] = useState(stored)
  if (stored !== prevStored) {
    setPrevStored(stored)
    setDraft(stored)
  }
  const commitUrl = (): void => {
    const trimmed = draft.trim()
    // Empty or invalid input goes back to the default address.
    const next = trimmed === '' ? '' : resolveNineRouterBaseUrl(trimmed)
    const value = next === NINE_ROUTER_BASE_URL ? '' : next
    setDraft(value)
    if (value !== stored) {
      updateSettings({ nineRouterBaseUrl: value === '' ? undefined : value })
    }
  }
  return (
    <SearchableSetting
      title={entry.title}
      description={entry.description}
      keywords={entry.keywords}
      className="space-y-1"
    >
      <SettingsRow
        label={t('components.settings.nineRouter.baseUrl', '9router address')}
        description={t(
          'components.settings.nineRouter.baseUrlHint',
          'Where the 9router answers (a tunnel counts). Default: {{value}}.',
          { value: NINE_ROUTER_BASE_URL }
        )}
        control={
          <Input
            value={draft}
            placeholder={NINE_ROUTER_BASE_URL}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitUrl}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="w-56"
          />
        }
      />
      <SettingsSwitchRow
        label={t(
          'components.settings.nineRouter.forAccounts',
          'Use 9router numbers on account chips'
        )}
        description={t(
          'components.settings.nineRouter.forAccountsHint',
          'Claude and Codex chips the 9router serves show its 5h and weekly usage; others keep their own reading.'
        )}
        checked={settings.nineRouterUsageForAccounts !== false}
        onChange={() =>
          updateSettings({
            nineRouterUsageForAccounts: settings.nineRouterUsageForAccounts === false
          })
        }
      />
      <NumberField
        label={t('components.settings.nineRouter.refresh', '9router refresh')}
        description={t(
          'components.settings.nineRouter.refreshHint',
          'Seconds between limit reads while the window is visible.'
        )}
        value={settings.nineRouterUsageRefreshSeconds ?? DEFAULT_NINE_ROUTER_REFRESH_SECONDS}
        defaultValue={DEFAULT_NINE_ROUTER_REFRESH_SECONDS}
        min={MIN_NINE_ROUTER_REFRESH_SECONDS}
        max={MAX_NINE_ROUTER_REFRESH_SECONDS}
        integer
        suffix="s"
        onChange={(nineRouterUsageRefreshSeconds) =>
          updateSettings({ nineRouterUsageRefreshSeconds })
        }
      />
    </SearchableSetting>
  )
}
