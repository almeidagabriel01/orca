import { useMemo } from 'react'
import { toast } from 'sonner'
import { ChevronDown, Loader2, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { findLaunchProjectRepo } from '@/runtime/agent-launch-settings/use-host-agent-launch-preferences'
import { worktreeLaunchWorkspace } from '@/lib/agent-session/launch/routing/agent-launch-route-input'
import { executionHostIdForStructuredTarget } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { projectAgentAccountChoice } from '../../../../../../shared/agent-launch/choices/project-agent-launch-defaults'
import {
  agentSupportsChatAccountChoice,
  agentSwitchesChatAccount
} from '../../../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import { getAccountDisplayName } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import { AccountDefaultBadge } from '@/components/status-bar/accounts/AccountSwitchRowItem'
import {
  claudeChatAccountRows,
  claudeChoiceRows,
  useHostClaudeAccounts
} from './host-claude-chat-accounts'
import type { NativeChatAccountControl } from '../../session/options/structured/use-structured-chat-account'
import type { NativeChatHarnessSwitchControl } from '../../session/options/structured/use-native-chat-harness-switch'
import { NativeChatAccountMenu } from './NativeChatAccountMenu'

/** The account control for the agent picked for the next message, where its account can be picked. */
function usePickedAgentAccount(
  harnessSwitch: NativeChatHarnessSwitchControl | null | undefined
): NativeChatAccountControl | undefined {
  const t = useTranslate()
  const agent = harnessSwitch?.pendingSwitch?.agent
  const target = harnessSwitch?.target
  const worktreeId = harnessSwitch?.worktreeId
  // Without a pick the chat launches on its project's account, so that one shows.
  const projectChoice = useAppStoreKey('repos', (repos) =>
    agent && target && worktreeId && agentSupportsChatAccountChoice(agent)
      ? projectAgentAccountChoice(
          findLaunchProjectRepo(
            { repos },
            worktreeLaunchWorkspace(worktreeId),
            executionHostIdForStructuredTarget(target)
          ),
          agent
        )
      : undefined
  )
  const choice = harnessSwitch?.pickedTargetSelection?.accountChoice ?? projectChoice
  const chooseAccount = harnessSwitch?.chooseAccount
  return useMemo(() => {
    if (!agent || !target || (!chooseAccount && agentSwitchesChatAccount(agent))) {
      return undefined
    }
    return {
      target,
      choice,
      accountSwitch: {
        agent,
        busy: false,
        pending: true,
        switchTo: async ({ accountChoice }) => {
          if (accountChoice && (await chooseAccount?.(accountChoice))) {
            return 'switched'
          }
          toast.error(
            t('components.native-chat.account.changeFailed', "Couldn't change the account.")
          )
          return 'failed'
        }
      }
    }
  }, [agent, target, choice, chooseAccount, t])
}

/** The account the next message runs on: the chat's, or the picked agent's while a switch waits. */
export function NativeChatComposerAccountPicker({
  control: chatControl,
  harnessSwitch
}: {
  control: NativeChatAccountControl | undefined
  harnessSwitch?: NativeChatHarnessSwitchControl | null
}): React.JSX.Element | null {
  const pickedControl = usePickedAgentAccount(harnessSwitch)
  const control = harnessSwitch?.pendingSwitch ? pickedControl : chatControl
  if (!control) {
    return null
  }
  return control.accountSwitch ? (
    <NativeChatAccountMenu
      // A menu open on one agent's accounts must not become another's.
      key={control.accountSwitch.agent}
      control={control}
      accountSwitch={control.accountSwitch}
      variant="pill"
    />
  ) : (
    <NativeChatComposerAccountOnlyPicker control={control} />
  )
}

export function NativeChatAccountLoadingPill(): React.JSX.Element {
  const t = useTranslate()
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      disabled
      className="min-w-0 max-w-40 shrink"
      aria-busy="true"
      aria-label={t('common.loading', 'Loading…')}
    >
      <Loader2 className="size-3 animate-spin shrink-0" aria-hidden />
    </Button>
  )
}

/** Picks which of the host's accounts this chat runs on, apart from the host-wide selection. */
function NativeChatComposerAccountOnlyPicker({
  control
}: {
  control: NativeChatAccountControl
}): React.JSX.Element | null {
  const t = useTranslate()
  const state = useHostClaudeAccounts(control.target)
  if (control.loading) {
    return <NativeChatAccountLoadingPill />
  }
  // With no saved account every chat already runs on the host's own login.
  if (!state || claudeChatAccountRows(state).length === 0) {
    return null
  }
  const { rows, value } = claudeChoiceRows(
    state,
    control.choice,
    t('accounts.ownLogin', "This computer's login")
  )
  const pinned = state.accounts.find((account) => account.id === value)
  const triggerLabel =
    rows.find((row) => row.value === value)?.label ??
    (pinned ? (getAccountDisplayName(pinned) ?? pinned.email) : value)
  const disabled = control.choose === undefined
  const title = t('components.native-chat.account.title', 'Account')
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild disabled={disabled}>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="min-w-0 max-w-40 shrink"
              aria-label={t(
                'components.native-chat.composer.pillAccessibleName',
                '{{value0}} {{value1}}',
                {
                  value0: title,
                  value1: triggerLabel
                }
              )}
            >
              <UserRound className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{triggerLabel}</span>
              <ChevronDown className="size-3" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {disabled
            ? t(
                'components.native-chat.account.locked',
                'This chat keeps the account it started on.'
              )
            : t(
                'components.native-chat.account.hint',
                'The account this chat runs on. Other chats use the default.'
              )}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="start" side="top" collisionPadding={8} className="w-72">
        <DropdownMenuRadioGroup aria-label={title} value={value}>
          {rows.map((row) => (
            <DropdownMenuRadioItem
              key={row.value}
              value={row.value}
              // An accountless chat saves even the shown row, so a later project default can't move it.
              onSelect={() =>
                (row.value !== value || control.choice === undefined) && control.choose?.(row.value)
              }
            >
              <div className="min-w-0 py-0.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate">{row.label}</span>
                  {row.isDefault ? <AccountDefaultBadge /> : null}
                </div>
                {row.description ? (
                  <div className="truncate text-xs font-normal text-muted-foreground">
                    {row.description}
                  </div>
                ) : null}
              </div>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
