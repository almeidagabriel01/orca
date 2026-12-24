import type React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { searchKeywords, type SearchKeywordTuple } from '../search/settings-search-keywords'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'

export function StatusBarSecondaryPoolToggles(): React.JSX.Element {
  const t = useTranslate()
  const showFable = useAppStoreKey('statusBarShowFable')
  const setShowFable = appStoreActions.setStatusBarShowFable
  const showAntigravityClaudeGpt = useAppStoreKey('statusBarShowAntigravityClaudeGpt')
  const setShowAntigravityClaudeGpt = appStoreActions.setStatusBarShowAntigravityClaudeGpt

  const fableTitle = t(
    'components.status-bar.usage.secondaryPools.showFable',
    'Show Fable in status bar'
  )
  const fableDesc = t(
    'components.status-bar.usage.secondaryPools.showFableDesc',
    'Include Claude Fable weekly usage alongside Session and Weekly in the status bar'
  )
  const claudeGptTitle = t(
    'components.status-bar.usage.secondaryPools.showAntigravityClaudeGpt',
    'Show Claude/GPT in status bar'
  )
  const claudeGptDesc = t(
    'components.status-bar.usage.secondaryPools.showAntigravityClaudeGptDesc',
    'Include Antigravity Claude/GPT pool windows alongside Session and Weekly in the status bar'
  )

  return (
    <>
      <SearchableSetting
        title={fableTitle}
        description={fableDesc}
        keywords={poolKeywords([['settings.forkSearch.kw.fable', 'fable']])}
      >
        <SettingsSwitchRow
          label={fableTitle}
          description={fableDesc}
          checked={showFable}
          onChange={() => setShowFable(!showFable)}
          ariaLabel={fableTitle}
        />
      </SearchableSetting>
      <SearchableSetting
        title={claudeGptTitle}
        description={claudeGptDesc}
        keywords={poolKeywords([
          ['settings.forkSearch.kw.antigravity', 'antigravity'],
          ['settings.forkSearch.kw.gpt', 'gpt']
        ])}
      >
        <SettingsSwitchRow
          label={claudeGptTitle}
          description={claudeGptDesc}
          checked={showAntigravityClaudeGpt}
          onChange={() => setShowAntigravityClaudeGpt(!showAntigravityClaudeGpt)}
          ariaLabel={claudeGptTitle}
        />
      </SearchableSetting>
    </>
  )
}

function poolKeywords(extra: SearchKeywordTuple[]): string[] {
  return searchKeywords([
    ['settings.forkSearch.kw.statusBar', 'status bar'],
    ['settings.forkSearch.kw.claude', 'claude'],
    ['settings.forkSearch.kw.usage', 'usage'],
    ['settings.forkSearch.kw.pool', 'pool'],
    ...extra
  ])
}
