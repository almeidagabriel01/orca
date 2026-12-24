import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { SettingsSearchEntry } from '@/components/settings/search/settings-search'
import { searchKeywords } from '../search/settings-search-keywords'

export function getJobQueueSettingsSearchEntries(t: Translate = translate): SettingsSearchEntry[] {
  return [
    {
      title: t('jobQueue.settings.offload', 'Offload to the Mac'),
      description: t(
        'jobQueue.settings.allowSearchDescription',
        'Which commands may run on the Mac.'
      ),
      keywords: searchKeywords([
        ['jobQueue.settings.kw.queue', 'queue'],
        ['jobQueue.settings.kw.heavy', 'heavy'],
        ['jobQueue.settings.kw.mac', 'mac'],
        ['jobQueue.settings.kw.vps', 'vps'],
        ['jobQueue.settings.kw.host', 'host'],
        ['jobQueue.settings.kw.allow', 'allow'],
        ['jobQueue.settings.kw.deny', 'deny']
      ])
    },
    {
      title: t('jobQueue.settings.capacity', 'Capacity'),
      keywords: searchKeywords([
        ['jobQueue.settings.kw.slots', 'slots'],
        ['jobQueue.settings.kw.memory', 'memory'],
        ['jobQueue.settings.kw.reserve', 'reserve'],
        ['jobQueue.settings.kw.queue', 'queue']
      ])
    },
    {
      title: t('jobQueue.settings.estimates', 'Estimates'),
      keywords: searchKeywords([
        ['jobQueue.settings.kw.duration', 'duration'],
        ['jobQueue.settings.kw.confidence', 'confidence'],
        ['jobQueue.settings.kw.learn', 'learn'],
        ['jobQueue.settings.kw.history', 'history'],
        ['jobQueue.settings.kw.eta', 'eta']
      ])
    }
  ]
}
