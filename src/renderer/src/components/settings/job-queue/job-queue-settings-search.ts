import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { SettingsSearchEntry } from '@/components/settings/search/settings-search'

export function getJobQueueSettingsSearchEntries(t: Translate = translate): SettingsSearchEntry[] {
  return [
    {
      title: t('jobQueue.settings.offload', 'Offload to the Mac'),
      description: t(
        'jobQueue.settings.allowSearchDescription',
        'Which commands may run on the Mac.'
      ),
      keywords: ['queue', 'heavy', 'mac', 'vps', 'host', 'allow', 'deny']
    },
    {
      title: t('jobQueue.settings.capacity', 'Capacity'),
      keywords: ['slots', 'memory', 'reserve', 'queue']
    },
    {
      title: t('jobQueue.settings.estimates', 'Estimates'),
      keywords: ['duration', 'confidence', 'learn', 'history', 'eta']
    }
  ]
}
