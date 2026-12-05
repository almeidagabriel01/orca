import type React from 'react'
import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { NINE_ROUTER_BASE_URL } from '../../../../../shared/nine-router/nine-router-contract'
import {
  DEFAULT_NINE_ROUTER_REFRESH_SECONDS,
  MAX_NINE_ROUTER_REFRESH_SECONDS,
  MIN_NINE_ROUTER_REFRESH_SECONDS,
  nineRouterAccountAliasKey,
  resolveNineRouterBaseUrl
} from '../../../../../shared/nine-router/nine-router-settings'
import {
  matchNineRouterAccounts,
  type NineRouterMatchCandidate
} from '../../../../../shared/nine-router/nine-router-account-match'
import { resolveAccountName } from '../../../../../shared/agent-accounts/account-names'
import { Input } from '../../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import {
  NumberField,
  SettingsBadge,
  SettingsRow,
  SettingsSwitchRow
} from '../form-controls/SettingsFormControls'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getNineRouterUsageEntry } from './appearance-usage-percentage-search'
import { useNineRouterUsage } from '../../status-bar/usage/use-nine-router-usage'
import { useAccountsPaneRoster } from '../accounts/use-accounts-pane-roster'

const AUTOMATIC_MATCH = '__automatic__'

type MappingAccount = NineRouterMatchCandidate & { name: string }

function mappingAccounts(
  settings: GlobalSettings,
  systemDefaults: { claude?: string; codex?: string }
): MappingAccount[] {
  const namedClaude = settings.claudeManagedAccounts.map((account, index) => ({
    key: `claude:${account.id}`,
    aliasKey: nineRouterAccountAliasKey('claude', account.id),
    provider: 'claude' as const,
    label: resolveAccountName(settings.accountNames, 'claude', {
      email: account.email,
      organization: account.organizationUuid
    }),
    name:
      resolveAccountName(settings.accountNames, 'claude', {
        email: account.email,
        organization: account.organizationUuid
      }) ??
      account.organizationName?.trim() ??
      `Claude account ${index + 1}`
  }))
  const namedCodex = settings.codexManagedAccounts.map((account, index) => ({
    key: `codex:${account.id}`,
    aliasKey: nineRouterAccountAliasKey('codex', account.id),
    provider: 'codex' as const,
    label: resolveAccountName(settings.accountNames, 'codex', {
      email: account.email,
      organization: account.workspaceAccountId
    }),
    name:
      resolveAccountName(settings.accountNames, 'codex', {
        email: account.email,
        organization: account.workspaceAccountId
      }) ??
      account.workspaceLabel?.trim() ??
      `Codex account ${index + 1}`
  }))
  const defaults = (['claude', 'codex'] as const).flatMap((provider): MappingAccount[] => {
    const name = systemDefaults[provider]?.trim()
    return name
      ? [
          {
            key: `${provider}:system-default`,
            aliasKey: nineRouterAccountAliasKey(provider, 'system-default'),
            provider,
            label: name,
            name: `${name} (${provider === 'claude' ? 'Claude' : 'Codex'} system default)`
          }
        ]
      : []
  })
  return [...namedClaude, ...namedCodex, ...defaults]
}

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
  const nineRouter = useNineRouterUsage(true)
  const { ownerClaudeAccounts, ownerCodexAccounts } = useAccountsPaneRoster(null)
  const accounts = mappingAccounts(settings, {
    claude: ownerClaudeAccounts.systemDefaultDisplayName,
    codex: ownerCodexAccounts.systemDefaultDisplayName
  })
  const routerAccounts = nineRouter?.usage.accounts ?? []
  const aliases = settings.nineRouterAccountAliases
  const matches = matchNineRouterAccounts(accounts, routerAccounts, aliases)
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
      {accounts.length > 0 ? (
        <div className="border-t border-border py-2">
          {routerAccounts.length === 0 ? (
            <p className="py-1 text-xs text-muted-foreground">
              {nineRouter?.usage.reachable === false
                ? t('components.settings.nineRouter.mappingOffline', '9router is unavailable.')
                : t(
                    'components.settings.nineRouter.mappingEmpty',
                    'No 9router accounts are available to map.'
                  )}
            </p>
          ) : null}
          {accounts.map((account) => {
            const matched = matches.get(account.key)
            const manual = account.aliasKey ? aliases?.[account.aliasKey] : undefined
            const options = routerAccounts.filter(
              (routerAccount) => routerAccount.provider === account.provider
            )
            const value = manual ?? AUTOMATIC_MATCH
            return (
              <SettingsRow
                key={account.key}
                label={account.name}
                description={
                  matched
                    ? t('components.settings.nineRouter.mappingMatched', 'Matched with {{name}}.', {
                        name: matched.label
                      })
                    : t(
                        'components.settings.nineRouter.mappingUnmatched',
                        'Not matched; this account keeps its native usage.'
                      )
                }
                labelAccessory={
                  <SettingsBadge tone={matched ? 'accent' : 'muted'}>
                    {manual
                      ? t('components.settings.nineRouter.mappingManual', 'Manual')
                      : matched
                        ? t('components.settings.nineRouter.mappingAutomatic', 'Automatic')
                        : t('components.settings.nineRouter.mappingNone', 'Unmatched')}
                  </SettingsBadge>
                }
                control={
                  <Select
                    value={value}
                    disabled={options.length === 0}
                    onValueChange={(next) => {
                      if (!account.aliasKey) {
                        return
                      }
                      const updated = { ...aliases }
                      if (next === AUTOMATIC_MATCH) {
                        delete updated[account.aliasKey]
                      } else {
                        updated[account.aliasKey] = next
                      }
                      updateSettings({
                        nineRouterAccountAliases:
                          Object.keys(updated).length > 0 ? updated : undefined
                      })
                    }}
                  >
                    <SelectTrigger size="sm" className="min-w-[180px]" aria-label={account.name}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={AUTOMATIC_MATCH}>
                        {t('components.settings.nineRouter.mappingAutoOption', 'Automatic')}
                      </SelectItem>
                      {options.map((routerAccount) => (
                        <SelectItem key={routerAccount.id} value={routerAccount.id}>
                          {routerAccount.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                }
              />
            )
          })}
        </div>
      ) : null}
    </SearchableSetting>
  )
}
