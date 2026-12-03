import type React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'

export function StatusBarSecondaryPoolToggles(): React.JSX.Element {
  const t = useTranslate()
  const showFable = useAppStore((s) => s.statusBarShowFable)
  const setShowFable = useAppStore((s) => s.setStatusBarShowFable)
  const showAntigravityClaudeGpt = useAppStore((s) => s.statusBarShowAntigravityClaudeGpt)
  const setShowAntigravityClaudeGpt = useAppStore((s) => s.setStatusBarShowAntigravityClaudeGpt)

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
        keywords={['status bar', 'claude', 'fable', 'usage', 'pool']}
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
        keywords={['status bar', 'antigravity', 'claude', 'gpt', 'usage', 'pool']}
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
