import { useCallback } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { admitFloatingWorkspaceHost } from '@/store/workspaces/floating/floating-workspace-host'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import { FLOATING_TERMINAL_WORKTREE_ID } from '#shared/workspace/identity/floating-workspace-id'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import {
  agentPickerFreshLaunchInputs,
  type AgentPickerDraft,
  type AgentPickerEntry
} from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import type { LaunchSource } from '../../../../../shared/telemetry/schemas/telemetry-property-schemas'
import type { NewTabAgentMenuRow } from '../../../../../shared/agent-launch/picker/agent-launch-picker-rows'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { rememberChosenModel } from '@/lib/agent-session/options/native-chat-session-option-settings-write'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { withShownTerminalEffort } from '@/components/agent/agent-picker-shown-effort'
import { captureNativeChatComposerFocusIntent } from '@/lib/text-input/focus/native-chat-composer-focus-intent'
import {
  agentLaunchPromptOwnership,
  newAgentPromptOutcome
} from '@/lib/agent-session/launch/prompt/new-agent-prompt-outcome'
import { activeAgentNotesSendFailureMessage } from '@/lib/agent-session/messaging/terminal/active-agent-note-send-result'
import { getAgentCatalog, getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { translate } from '@/i18n/i18n'
import { readAgentMenuTerminalPending } from '@/lib/agent-session/launch/routing/agent-menu-launch-facts'
import { nineRouterTerminalAgent, type PickerAccount } from './new-tab-account-rows'
import { selectChatHostAntigravityAccount } from '@/components/native-chat/composer/controls/native-chat-antigravity-select'
import { AGENT_CHAT_ACCOUNT_OPTION_ID } from '#shared/agent-launch/accounts/agent-chat-account-choice'
import {
  startsMemberSideChat,
  botChatDefaults,
  botOfHome
} from '../../terminal/keyboard-shortcuts/agent-tab-shortcut-launch'

export type QuickLaunchAgentMenuItemsProps = {
  worktreeId: string
  groupId: string
  /** Reuse the tab bar’s focus handoff after creating a terminal tab. */
  onFocusTerminal: (tabId: string) => void
  /** Forward the initial prompt; delivery policy determines submission versus a user-confirmed draft. */
  prompt?: string
  /** Use non-default modes for generated context that must not become shell syntax. */
  promptDelivery?: 'auto-submit' | 'draft' | 'submit-after-ready'
  /** Default launch telemetry to tab_bar_quick_launch. */
  launchSource?: LaunchSource
  sendingReviewNotes?: boolean
  canSendPrompt?: () => boolean
  /** Called after a prompt is queued into the agent, or immediately for argv prompt launches. */
  onPromptDelivered?: () => void
  onPromptDeliveryUnconfirmed?: () => void
  /** Given the launch's own delivery result while the prompt is still on its way. */
  onPromptHandedOff?: (delivered: Promise<unknown>) => void
  /** Nothing to send: e.g. every note is already on its way, so no agent is started. */
  disabled?: boolean
}

export function getCatalogEntry(agent: string): { id: string; label: string } | null {
  const builtIn = getAgentCatalog().find((a) => a.id === agent)
  if (builtIn) {
    return builtIn
  }
  const label = getAgentLabel(agent)
  return { id: agent, label }
}

export function useTabAgentMenuLaunch({
  worktreeId,
  groupId,
  onFocusTerminal,
  prompt,
  promptDelivery,
  launchSource,
  sendingReviewNotes,
  canSendPrompt,
  onPromptDelivered,
  onPromptDeliveryUnconfirmed,
  onPromptHandedOff,
  disabled,
  onFocusHostTerminal,
  onFocusChat
}: QuickLaunchAgentMenuItemsProps & {
  onFocusHostTerminal?: () => void
  /** A New Chat opened at once: its composer takes the focus the menu gives back. */
  onFocusChat?: (tabId: string) => void
}) {
  const launchNow = useCallback(
    (
      row: NewTabAgentMenuRow,
      draft?: AgentPickerDraft,
      pickerEntry?: AgentPickerEntry,
      account?: PickerAccount
    ) => {
      if (
        disabled ||
        row.kind === 'chat-unavailable' ||
        (row.kind !== 'chat' &&
          readAgentMenuTerminalPending(useAppStore.getState(), readRuntimeStatuses(), {
            worktreeId
          }))
      ) {
        return false
      }
      if (canSendPrompt && !canSendPrompt()) {
        return false
      }
      if (sendingReviewNotes && row.kind === 'terminal' && row.custom) {
        toast.error(
          translate('auto.store.slices.ui.53883b7bc3', "Couldn't send to {{value0}}", {
            value0: row.displayName || row.agent
          }),
          {
            id: 'custom-cli-review-notes',
            description: translate(
              'components.agentNotes.customCliUnavailable',
              'Your notes are still editable. Choose a built-in agent if available.'
            )
          }
        )
        return false
      }
      const floatingHostId =
        worktreeId === FLOATING_TERMINAL_WORKTREE_ID
          ? admitFloatingWorkspaceHost(useAppStore.getState(), row.executionHostId)
          : undefined
      if (floatingHostId === null) {
        return false
      }
      if (prompt === undefined && !draft?.prompt && startsMemberSideChat(worktreeId, row.agent)) {
        return true
      }
      // 9router rows start the router agent in a terminal; only Claude's also has a chat route.
      const nineRouterAgent = nineRouterTerminalAgent(account, row.kind)
      const agent = nineRouterAgent ?? row.agent
      const entry = getCatalogEntry(agent)
      const label = entry?.label ?? agent
      const chosen =
        !nineRouterAgent && draft
          ? agentPickerFreshLaunchInputs(
              pickerEntry ? withShownTerminalEffort(pickerEntry, draft) : draft,
              {
                surface: row.kind === 'chat' ? 'chat' : 'terminal',
                executionHostId: row.executionHostId
              },
              pickerEntry
            )
          : undefined
      const requestId = createNonSecureContextUuid()
      const chatTarget =
        row.kind === 'chat' ? structuredAgentSessionTargetForHost(row.executionHostId) : null
      if (chosen && chatTarget && !botOfHome(worktreeId)) {
        // Saved before the chat opens, so a model picked inside it is always the later write.
        const options = chosen.chatSessionOptions ?? chosen.sessionOptions
        rememberChosenModel(chatTarget, agent, options, requestId)
      }
      const draftInputs = nineRouterAgent
        ? {}
        : // Like the New Agent shortcut, a bot home's chat starts on the bot's saved choices.
          (chosen ?? { chatSessionOptions: botChatDefaults(worktreeId, agent) })
      const result = launchAgentInNewTabWithOutcome({
        requestId,
        focusIntent: captureNativeChatComposerFocusIntent(),
        ...(row.kind === 'chat' || row.kind === 'cli' || (row.kind === 'terminal' && row.custom)
          ? {
              requestedSurface:
                row.kind === 'chat' && !nineRouterAgent ? ('chat' as const) : ('terminal' as const),
              selectedExecutionHostId: row.executionHostId
            }
          : {}),
        agent,
        ...draftInputs,
        // Claude chats pin the account as a create option, like the composer's account pill.
        ...(account?.agent === 'claude' && row.kind === 'chat'
          ? {
              chatSessionOptions: {
                ...draftInputs.chatSessionOptions,
                [AGENT_CHAT_ACCOUNT_OPTION_ID]: account.id
              }
            }
          : {}),
        worktreeId,
        ...(floatingHostId && floatingHostId !== LOCAL_EXECUTION_HOST_ID
          ? { workspaceExecutionHostId: floatingHostId }
          : {}),
        groupId,
        // A caller's prompt (notes) owns the launch; otherwise the picker panel's typed one.
        ...(prompt !== undefined ? { prompt } : draft?.prompt ? { prompt: draft.prompt } : {}),
        ...(promptDelivery !== undefined ? { promptDelivery } : {}),
        ...(launchSource !== undefined ? { launchSource } : {}),
        ...(onPromptDelivered !== undefined ? { onPromptDelivered } : {}),
        ...(onPromptDeliveryUnconfirmed ? { onPromptDeliveryUnconfirmed } : {}),
        // Notes keep their text until it goes out, so the new chat's composer never gets a copy.
        ...(onPromptHandedOff ? { promptKeptByCaller: true as const } : {})
      })
      if (!result || 'refused' in result) {
        return false
      }
      if (onPromptHandedOff && result.promptDeliveryResult) {
        const outcome = newAgentPromptOutcome({ delivery: result.promptDeliveryResult })
        onPromptHandedOff(outcome)
        // The notes keep the text, so they say once why it did not go, as a send to a chat does.
        void outcome.then(({ failure }) => {
          if (failure) {
            toast.error(
              translate('auto.store.slices.ui.53883b7bc3', "Couldn't send to {{value0}}", {
                value0: label
              }),
              {
                description: activeAgentNotesSendFailureMessage(failure.status, {
                  explicitTarget: true,
                  code: failure.code
                })
              }
            )
          }
        })
      }
      if (result.surface.kind === 'local-chat') {
        onFocusChat?.(result.surface.tabId)
      } else if (result.surface.kind !== 'local-terminal') {
        onFocusHostTerminal?.()
      } else {
        onFocusTerminal(result.surface.tabId)
      }
      // A setup submission waits for actual prompt ownership, not just surface dispatch.
      return !draft?.prompt || agentLaunchPromptOwnership(result.promptDeliveryResult)
    },
    [
      worktreeId,
      groupId,
      onFocusTerminal,
      prompt,
      promptDelivery,
      launchSource,
      sendingReviewNotes,
      canSendPrompt,
      onPromptDelivered,
      onPromptDeliveryUnconfirmed,
      onPromptHandedOff,
      disabled,
      onFocusHostTerminal,
      onFocusChat
    ]
  )

  return useCallback(
    (
      row: NewTabAgentMenuRow,
      draft?: AgentPickerDraft,
      pickerEntry?: AgentPickerEntry,
      account?: PickerAccount
    ) => {
      if (!account?.agySelect || disabled || row.kind === 'chat-unavailable') {
        return launchNow(row, draft, pickerEntry, account)
      }
      // Antigravity has one login on the host: select it first, then start the chat on it.
      void selectChatHostAntigravityAccount(
        account.owner,
        account.agyState ?? null,
        account.agySelect
      ).then((selected) => selected && launchNow(row, draft, pickerEntry))
      return true
    },
    [disabled, launchNow]
  )
}
