import { defineFixture } from '../../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useAppStore } from '@/store'
import { SettingsSection } from '../section-layout/SettingsSection'
import { JobQueueSettingsPane } from './JobQueueSettingsPane'

function Pane(): React.JSX.Element | null {
  const settings = useAppStore((state) => state.settings)
  if (!settings) {
    return null
  }
  const updateSettings = async (updates: Partial<GlobalSettings>): Promise<void> => {
    useAppStore.setState({ settings: { ...settings, ...updates } })
  }
  return (
    <div className="settings-view-shell px-4">
      <SettingsSection
        id="job-queue"
        title="Command queue"
        description="How Orca orders heavy commands, picks the host, estimates time and learns from past runs."
        forceVisible
      >
        <JobQueueSettingsPane settings={settings} updateSettings={updateSettings} />
      </SettingsSection>
    </div>
  )
}

export const defaults = defineFixture({
  width: 784,
  store: { settings: getDefaultSettings('/Users/test') },
  render: () => <Pane />
})

export const macOffload = defineFixture({
  width: 784,
  store: {
    settings: {
      ...getDefaultSettings('/Users/test'),
      jobScheduler: { offloadEnabled: true, estimatePercentile: 90 }
    }
  },
  render: () => <Pane />
})
