import type { AgentSessionChangeSurface } from '#shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import type { NativeChatComposerPickedSwitch } from '../controls/native-chat-harness-switcher-options'
import type { AgentPickerEntry } from '#shared/agent-launch/picker/agent-launch-picker'
import type { StructuredAgentSessionTargetSelection } from '#shared/agent-session/requests/structured-agent-session-send-mutation'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import type { NativeChatAccountLock } from './native-chat-account-lock'
import type { NativeChatHarnessSwitchUnavailable } from './use-harness-switch-availability'

export type NativeChatHarnessSwitchControl = {
  /** Currently active harness of this chat on the host. */
  activeAgent: string
  /** The pick of another agent the next send carries, or null; `changedVia` names a stage made outside this chat. */
  pendingSwitch:
    | (NativeChatComposerPickedSwitch & { changedVia?: AgentSessionChangeSurface })
    | null
  /** First waiting queued card that will move the chat to another agent, or null. */
  queuedSwitch?: { agent: string } | null
  /** Effective harness displayed in the composer switcher pill. */
  selectedAgent: string
  /** True while a composer selection is being applied. */
  switching: boolean
  /** Worktree owning this chat; used to load multi-agent inventory only when the popover opens. */
  worktreeId?: string
  /** Execution target owning this chat; used for remote detection when no worktreeId exists. */
  target?: RuntimeClientTarget
  sessionId?: string
  /** Supplied entries for fixtures/tests; production loads lazily on popover open. */
  entries?: AgentPickerEntry[]
  /** Picks the composer's agent; every later send targets it until the next pick. */
  switchTo: (
    agent: string,
    options?: Readonly<Record<string, string>>,
    modelLabel?: string,
    confirmedHomeSwitch?: boolean
  ) => Promise<boolean>
  /** What each send carries while switching is released: the pick, or the chat's own agent. */
  targetSelection?: StructuredAgentSessionTargetSelection
  /** Set only while the pick names another agent than the chat runs. */
  pickedTargetSelection?: StructuredAgentSessionTargetSelection
  clearingPick?: boolean
  targetModelLabel?: string
  /** Picks another agent on this account, keeping the model already picked for it. `declined`: the
   *  person was asked first and said no. */
  chooseAccount?: (
    agent: string,
    accountChoice: string,
    confirmedHomeSwitch?: boolean
  ) => Promise<boolean | 'declined'>
  /** Why another agent's account can't be chosen; undefined for one that can. */
  accountLock?: (agent: string) => NativeChatAccountLock | undefined
  /** Why another agent can't be picked here; absent when it can. */
  unavailable?: NativeChatHarnessSwitchUnavailable
  /** Set in a bot's own chats, which need the tools and memory on the bot's host. */
  localOnly?: true
  /** Suppress pre-work switch banners/tooltips when no turn has started yet. */
  hidePendingSwitchNotice?: boolean
}
