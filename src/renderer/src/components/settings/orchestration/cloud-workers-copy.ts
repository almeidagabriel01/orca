import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { searchKeywords } from '../search/settings-search-keywords'

export function getCloudWorkersTitle(t: Translate = translate): string {
  return t(
    'auto.components.settings.OrchestrationPane.cloudWorkersTitle',
    'Let agents start cloud workers'
  )
}

export function getCloudWorkersDescription(t: Translate = translate): string {
  return t(
    'auto.components.settings.OrchestrationPane.cloudWorkersDescription',
    "Claude chats, bots included, can send long or heavy tasks to Claude's cloud. This uses your plan's limits. Chats outside a bot have their own switch in the Local/Cloud menu."
  )
}

export function getCloudWorkersPerChatTitle(t: Translate = translate): string {
  return t('cloudRunWorker.perChatTitle', 'Cloud workers per chat')
}

export function getCloudWorkersPerChatDescription(t: Translate = translate): string {
  return t(
    'cloudRunWorker.perChatDescription',
    'Set how many cloud workers one chat can run at once.'
  )
}

export function getCloudWorkersSearchKeywords(): string[] {
  return searchKeywords([
    ['auto.components.settings.OrchestrationPane.cloudWorkersKeywordCloud', 'cloud'],
    ['auto.components.settings.orchestration.search.741dfc03fa', 'worker'],
    ['auto.components.settings.OrchestrationPane.cloudWorkersKeywordDelegate', 'delegate']
  ])
}
