import { cliLoginLabel } from '#shared/agent-accounts/cli-login-label'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { worktreeLaunchWorkspace } from '@/lib/agent-session/launch/routing/agent-launch-route-input'
import { findLaunchProjectRepo } from '@/runtime/agent-launch-settings/use-host-agent-launch-preferences'
import { executionHostIdForStructuredTarget } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  AGENT_CHAT_HOST_ACCOUNT,
  AGENT_CHAT_SYSTEM_ACCOUNT,
  agentSwitchesChatAccount
} from '#shared/agent-launch/accounts/agent-chat-account-choice'
import { getAccountDisplayName } from '#shared/agent-accounts/managed-account-display-names'
import type { ProviderAccountsSnapshot } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import { projectAgentAccountChoice } from '#shared/agent-launch/choices/project-agent-launch-defaults'
import { normalizeUsagePercentageDisplay } from '#shared/agent-usage/display/usage-percentage-display'
import type { NativeChatHarnessSwitchControl } from '../../session/options/structured/use-native-chat-harness-switch'
import type { NativeChatAccountControl } from '../../session/options/structured/use-structured-chat-account'
import {
  accountMenuModel,
  type SwitchRow,
  type SwitchRowUsage
} from './native-chat-agent-switch-rows'
import { composerAccountView, type ComposerAccountView } from './native-chat-composer-account-view'
import { useHostChatAccounts } from './use-host-chat-accounts'
import { useNativeChatAccountPick } from './use-native-chat-account-pick'

const LISTED_AGENTS = ['antigravity', 'opencode', 'devin', 'muse']

/** The account half of the composer's one agent, account and model button. */
export type NativeChatComposerAccount = {
  /** The account the next message runs on; null while it loads. */
  label: string | null
  usage?: SwitchRowUsage
  /** That account is 9router, so the button wears its logo. */
  nineRouter: boolean
  onOpen: () => void
  /** The agent the next message goes to: only its account is checked. */
  selectedAgent: string
  view: (agent: string) => ComposerAccountView
  /** `close` runs when the pick asks its question outside the menu. */
  pick: (agent: string, row: SwitchRow, close: () => void) => void
  switching: boolean
  retry: () => void
  /** Rendered outside the menu, which closes under it. */
  dialog: ReactNode
}

/** The account a choice names, for one whose row isn't listed. */
function pinnedAccount(
  agent: string,
  choice: string | undefined,
  accounts: ProviderAccountsSnapshot | null,
  t: Translate
): { name: string | null } | undefined {
  if (!choice || choice === AGENT_CHAT_HOST_ACCOUNT || !agentSwitchesChatAccount(agent)) {
    return undefined
  }
  if (choice === AGENT_CHAT_SYSTEM_ACCOUNT) {
    return { name: cliLoginLabel(agent === 'codex' ? 'codex' : 'claude', t) }
  }
  const saved = accounts?.[agent === 'codex' ? 'codex' : 'claude'].accounts
  const account = saved?.find(({ id }) => id === choice)
  return { name: account ? (getAccountDisplayName(account) ?? account.email) : null }
}

const isLoneAccount = ({ rows, value }: ComposerAccountView): boolean =>
  rows.length === 1 && rows[0].value === value

/** The accounts of the chat's agent, and of every agent its next message can go to. */
export function useNativeChatComposerAccount({
  agent,
  control,
  harnessSwitch
}: {
  agent: string
  control: NativeChatAccountControl
  harnessSwitch: NativeChatHarnessSwitchControl | null | undefined
}): NativeChatComposerAccount {
  const t = useTranslate()
  const locale = useIntlLocale()
  const display = normalizeUsagePercentageDisplay(useAppStoreKey('usagePercentageDisplay'))
  const { target } = control
  const activeAgent = harnessSwitch?.activeAgent ?? agent
  const shownAgent = harnessSwitch?.selectedAgent ?? activeAgent
  const [opened, setOpened] = useState(false)
  // Read when the menu opens, so readings whose window has since reset stop counting.
  const [now, setNow] = useState(Date.now)
  const host = useHostChatAccounts(target, opened ? LISTED_AGENTS : [shownAgent])
  const picker = useNativeChatAccountPick(host.selectAntigravity)
  const worktreeId = harnessSwitch?.worktreeId
  // Without a pick an agent starts on its project's account, so that one shows.
  const projectChoice = useAppStoreKey('repos', (repos) =>
    worktreeId
      ? projectAgentAccountChoice(
          findLaunchProjectRepo(
            { repos },
            worktreeLaunchWorkspace(worktreeId),
            executionHostIdForStructuredTarget(target)
          ),
          'claude'
        )
      : undefined
  )
  const agentView = (shown: string): ComposerAccountView => {
    const active = shown === activeAgent
    const picked = harnessSwitch?.pickedTargetSelection
    const lock = active
      ? control.lock
      : agentSwitchesChatAccount(shown)
        ? harnessSwitch?.accountLock?.(shown)
        : undefined
    const choice = active
      ? control.choice
      : ((picked?.agent === shown ? picked.accountChoice : undefined) ??
        (shown === 'claude' ? projectChoice : undefined))
    const pinned = pinnedAccount(shown, choice, host.accounts, t)
    return composerAccountView({
      model: accountMenuModel({
        agent: shown,
        pending: !active,
        choice,
        accounts: host.accounts,
        usage: host.usage,
        display,
        now,
        locale,
        t,
        accountLabels: host.accountLabels,
        ...(host.antigravityAccounts ? { antigravityAccounts: host.antigravityAccounts } : {})
      }),
      read: host.readOf(shown),
      ...(pinned ? { pinned } : {}),
      ...(active && control.loading ? { choiceLoading: true } : {}),
      ...(lock ? { lock } : {}),
      ...(active && control.accountSwitch?.busy ? { busy: true } : {}),
      agentName: structuredAgentLabel(shown),
      t
    })
  }
  // Another agent's lone account is still a way to that agent.
  const viewOf = (shown: string): ComposerAccountView => {
    const view = agentView(shown)
    return shown !== shownAgent && isLoneAccount(view) ? { ...view, choosable: true } : view
  }
  const pick = async (
    shown: string,
    row: SwitchRow,
    { value, alone }: { value: string; alone: boolean },
    close: () => void
  ): Promise<void> => {
    if (shown === activeAgent) {
      // Back to the chat's own agent first: the account then moves the chat itself.
      if (
        (harnessSwitch?.pendingSwitch || harnessSwitch?.clearingPick) &&
        !(await harnessSwitch.switchTo(shown))
      ) {
        return
      }
      const { accountSwitch } = control
      if (!accountSwitch && row.agySelect && !row.disabled) {
        // agy's login is the host's, so choosing it needs nothing of this chat.
        await host.selectAntigravity(row.agySelect)
      } else if (accountSwitch && picker.pick({ row, value, accountSwitch })) {
        close()
      }
      return
    }
    const { accountChoice } = row.target
    if (accountChoice && !alone) {
      const saved = await harnessSwitch?.chooseAccount?.(shown, accountChoice)
      if (!saved) {
        toast.error(
          t('components.native-chat.account.changeFailed', "Couldn't change the account.")
        )
      }
      return
    }
    if ((shown === shownAgent || (await harnessSwitch?.switchTo(shown))) && row.agySelect) {
      await host.selectAntigravity(row.agySelect)
    }
  }
  const current = viewOf(shownAgent)
  return {
    label: current.label,
    ...(current.usage ? { usage: current.usage } : {}),
    nineRouter: current.rows.some((row) => row.nineRouter && row.value === current.value),
    onOpen: () => {
      setOpened(true)
      setNow(Date.now())
      host.refresh()
    },
    selectedAgent: shownAgent,
    view: viewOf,
    pick: (shown, row, close) => {
      const view = viewOf(shown)
      void pick(shown, row, { value: view.value, alone: isLoneAccount(view) }, close)
    },
    switching: picker.switching,
    retry: host.refresh,
    dialog: picker.dialog
  }
}
