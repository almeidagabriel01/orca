import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { JobQueueSettingsPane } from '../job-queue/JobQueueSettingsPane'
import { SettingsSection } from '../section-layout/SettingsSection'
import type { SettingsRenderContext } from './settings-render-context'

export function renderJobQueueSettingsSection(
  context: SettingsRenderContext,
  t: Translate = translate
): React.JSX.Element {
  const { model, navigation, view } = context
  return (
    <SettingsSection
      id="job-queue"
      title={t('jobQueue.settings.title', 'Command queue')}
      description={t(
        'jobQueue.settings.description',
        'How Orca orders heavy commands, picks the host, estimates time and learns from past runs.'
      )}
      searchEntries={navigation.getSectionSearchEntries('job-queue')}
    >
      {view.isSectionMounted('job-queue') ? (
        <JobQueueSettingsPane
          settings={model.settings}
          updateSettings={model.updateSettingsOrThrow}
        />
      ) : null}
    </SettingsSection>
  )
}
