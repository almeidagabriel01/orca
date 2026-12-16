import { effectiveParams } from '../../../../../shared/job-scheduler/vps-heavy-params'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { PinnedSignature } from '../../../../../shared/job-scheduler/job-scheduler-types'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { SettingsSection } from '../section-layout/SettingsSection'
import { JobQueueSettingsPane } from './JobQueueSettingsPane'

const NOW = 1_795_450_000_000
const DAY = 24 * 60 * 60 * 1000

const samplePinned: PinnedSignature[] = [
  {
    signature: 'orca::supabase db reset',
    label: 'supabase db reset',
    reason: 'Falhou 2 vezes seguidas no Mac (Docker local ausente)',
    since: NOW - 2 * DAY,
    expiresAt: NOW + 12 * DAY
  },
  {
    signature: 'orca::pnpm build:release',
    label: 'pnpm build:release',
    reason: 'Fixado na VPS por usar artefatos e segredos de release',
    since: NOW - 5 * DAY,
    expiresAt: null
  }
]

function Pane({
  native = false,
  advancedDefaultOpen = false
}: {
  native?: boolean
  advancedDefaultOpen?: boolean
}): React.JSX.Element | null {
  const settings = useAppStoreKey('settings')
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
        <JobQueueSettingsPane
          settings={settings}
          updateSettings={updateSettings}
          initialPinned={samplePinned}
          initialParams={
            native
              ? effectiveParams(
                  { minJobs: 6, tune: { shortReserveMB: 2048 } },
                  { platform: 'linux', cpus: 16 }
                )
              : undefined
          }
          paramsOpenGroups={['autoMax']}
          advancedDefaultOpen={advancedDefaultOpen}
        />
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
  render: () => <Pane advancedDefaultOpen />
})

export const manualMax = defineFixture({
  width: 784,
  store: {
    settings: { ...getDefaultSettings('/Users/test'), jobScheduler: { autoConcurrency: false } }
  },
  render: () => <Pane />
})

export const nativeParams = defineFixture({
  width: 784,
  store: { settings: { ...getDefaultSettings('/Users/test'), uiLanguage: 'pt' } },
  render: () => <Pane native />
})
