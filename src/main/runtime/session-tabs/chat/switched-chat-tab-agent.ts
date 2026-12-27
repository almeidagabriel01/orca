import type { AgentSessionStatusSummary } from '#shared/agent-session/agent-session-wire'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import { chatTabId } from './agent-session-tab-layout'
import type { ChatTabsDeps } from './chat-tabs-contract'
import type { LocalChatTabs } from './local-chat-tabs'
import { projectChatRowAgent } from './structured-session-tab-publication'
import type { WindowlessChatTabs } from './windowless-chat-tabs'

/** A chat switched agents: its saved tab and its snapshot row follow, as a window's own tab does. */
export class SwitchedChatTabAgent {
  // ponytail: one entry per chat seen this run; drop on close if it ever matters.
  private readonly agents = new Map<string, string>()

  constructor(
    private readonly deps: Pick<ChatTabsDeps, 'sessions' | 'tabs'>,
    private readonly controls: { windowlessTabs: WindowlessChatTabs; localChatTabs: LocalChatTabs }
  ) {}

  follow(chat: Pick<AgentSessionStatusSummary, 'sessionId' | 'workspaceId' | 'agent'>): void {
    const { sessionId, workspaceId, agent } = chat
    const prior = this.agents.get(sessionId)
    this.agents.set(sessionId, agent)
    if (prior === undefined || prior === agent) {
      return
    }
    const { sessions, tabs } = this.deps
    void this.controls.windowlessTabs.change(
      workspaceId,
      [{ open: { sessionId, agent, tabId: chatTabId(sessionId) } }],
      (change) => this.controls.localChatTabs.mayChangeSavedTab(change)
    )
    if (sessions.workspaceSessions.tryGetHostId(workspaceId) === LOCAL_EXECUTION_HOST_ID) {
      projectChatRowAgent(tabs, chat, (snapshot) => tabs.emitMobileSessionTabsSnapshot(snapshot))
    }
  }
}
