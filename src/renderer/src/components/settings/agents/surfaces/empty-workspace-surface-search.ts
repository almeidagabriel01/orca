import { translate } from '@/i18n/i18n'
import { searchKeywords } from '../../search/settings-search-keywords'

export const EMPTY_WORKSPACE_SURFACE_SECTION_ID = 'agents-empty-workspace-surface'

export function getEmptyWorkspaceSurfaceSearchEntry() {
  return {
    targetSectionId: EMPTY_WORKSPACE_SURFACE_SECTION_ID,
    title: translate('settings.agents.emptyWorkspace.title', 'Opening a workspace with no tabs'),
    description: translate(
      'settings.agents.emptyWorkspace.descriptionDefaultAgent',
      "Any item of the + menu, the project's default agent (else the global one), or nothing."
    ),
    keywords: searchKeywords([
      ['settings.chat.providers.searchTerminal', 'terminal'],
      ['settings.agents.emptyWorkspace.keyword', 'workspace']
    ])
  }
}
