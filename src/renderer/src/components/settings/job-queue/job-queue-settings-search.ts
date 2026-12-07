import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { SettingsSearchEntry } from '@/components/settings/search/settings-search'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export function getJobQueueSettingsSearchEntries(t: Translate = translate): SettingsSearchEntry[] {
  return [
    {
      title: t('jobQueue.settings.offload', 'Offload to the Mac'),
      description: t(
        'jobQueue.settings.allowSearchDescription',
        'Which commands may run on the Mac.'
      ),
      keywords: [
        ...translateSearchKeyword('jobQueue.settings.kw.queue', 'queue'),
        ...translateSearchKeyword('jobQueue.settings.kw.heavy', 'heavy'),
        ...translateSearchKeyword('jobQueue.settings.kw.mac', 'mac'),
        ...translateSearchKeyword('jobQueue.settings.kw.vps', 'vps'),
        ...translateSearchKeyword('jobQueue.settings.kw.host', 'host'),
        ...translateSearchKeyword('jobQueue.settings.kw.allow', 'allow'),
        ...translateSearchKeyword('jobQueue.settings.kw.deny', 'deny')
      ]
    },
    {
      title: t('jobQueue.settings.capacity', 'Capacity'),
      keywords: [
        ...translateSearchKeyword('jobQueue.settings.kw.slots', 'slots'),
        ...translateSearchKeyword('jobQueue.settings.kw.memory', 'memory'),
        ...translateSearchKeyword('jobQueue.settings.kw.reserve', 'reserve'),
        ...translateSearchKeyword('jobQueue.settings.kw.queue', 'queue')
      ]
    },
    {
      title: t('jobQueue.settings.estimates', 'Estimates'),
      keywords: [
        ...translateSearchKeyword('jobQueue.settings.kw.duration', 'duration'),
        ...translateSearchKeyword('jobQueue.settings.kw.confidence', 'confidence'),
        ...translateSearchKeyword('jobQueue.settings.kw.learn', 'learn'),
        ...translateSearchKeyword('jobQueue.settings.kw.history', 'history'),
        ...translateSearchKeyword('jobQueue.settings.kw.eta', 'eta')
      ]
    }
  ]
}
