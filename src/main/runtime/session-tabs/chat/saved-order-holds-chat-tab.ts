import { isReopenedChatTabId } from '../../../../shared/agent-session/view/structured-agent-session-host-tab-id'
import type { MainSessionTabRows } from '../layout/main-session-tab-rows'

/** Whether the saved rows still carry this chat's tab; a reopened tab id only matches itself. */
export const savedOrderHoldsChatTab = (
  savedOrder: MainSessionTabRows | undefined,
  sessionId: string,
  tabId: string
): boolean =>
  savedOrder?.tabs.some(
    (tab) =>
      tab.type === 'agent-session' &&
      tab.sessionId === sessionId &&
      (tab.id === tabId || (!isReopenedChatTabId(tab.id) && !isReopenedChatTabId(tabId)))
  ) === true
