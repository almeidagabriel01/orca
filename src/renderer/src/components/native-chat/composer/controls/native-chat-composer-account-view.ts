import type { Translate } from '@/i18n/use-translate'
import type { NativeChatAccountLock } from '../../session/options/structured/native-chat-account-lock'
import type { AccountsRead } from './host-agent-account-labels'
import type { AccountMenuModel, SwitchRow, SwitchRowUsage } from './native-chat-agent-switch-rows'

export type ComposerAccountView = {
  /** What the composer's button calls the account; null only while it loads. */
  label: string | null
  /** That account's tightest window; absent without a reading. */
  usage?: SwitchRowUsage
  read: AccountsRead
  rows: SwitchRow[]
  value: string
  /** False with one account, or where the choice is locked. */
  choosable: boolean
  locked?: boolean
  /** Why the account can't be chosen, or what choosing it does. */
  notice: string | null
}

/** One agent's accounts in the composer's menu. It always names an account or says why it can't. */
export function composerAccountView({
  model,
  read,
  pinned,
  choiceLoading = false,
  lock,
  busy = false,
  agentName,
  t
}: {
  model: AccountMenuModel
  read: AccountsRead
  /** The account the chat is pinned to, where it has one. */
  pinned?: { name: string | null }
  /** The chat's own account isn't known yet, so the host's default must not stand in for it. */
  choiceLoading?: boolean
  lock?: NativeChatAccountLock
  busy?: boolean
  agentName: string
  t: Translate
}): ComposerAccountView {
  const failed = read === 'failed'
  // A read that failed ends the wait: the menu then says so and offers Retry.
  if (!failed && (choiceLoading || (read === 'loading' && model.currentLabel === null))) {
    return {
      label: null,
      read: 'loading',
      rows: [],
      value: model.value,
      choosable: false,
      notice: null
    }
  }
  // The host's default must not stand in for a pinned account that isn't listed.
  const unlisted = choiceLoading || (pinned !== undefined && model.currentLabel === null)
  const label = unlisted
    ? (pinned?.name ?? t('components.native-chat.account.unavailable', 'Account unavailable'))
    : (model.currentLabel ?? t('components.native-chat.agentSwitch.hostAccount', 'Host account'))
  const rows = unlisted && failed ? model.rows.filter((row) => row.nineRouter) : model.rows
  const several = rows.length > (unlisted ? 0 : 1)
  const notice = !several
    ? null
    : lock === 'serverOld'
      ? t(
          'components.native-chat.account.serverOld',
          'This server is on an older version, so {{agent}} runs on {{account}}. Update it to choose another account.',
          { agent: agentName, account: label }
        )
      : lock === 'started'
        ? t('components.native-chat.account.locked', 'This chat keeps the account it started on.')
        : lock === 'notReady'
          ? t(
              'components.native-chat.account.notReady',
              'You can choose the account once the chat is ready.'
            )
          : busy
            ? t(
                'components.native-chat.agentSwitch.busyHint',
                'The agent is responding. Picking an account stops the turn first.'
              )
            : rows.some((row) => row.agySelect)
              ? t(
                  'components.native-chat.agentSwitch.agyEveryChat',
                  'Switches all Antigravity chats'
                )
              : null
  const usage = unlisted ? undefined : rows.find((row) => row.value === model.value)?.usage
  return {
    label,
    ...(usage ? { usage } : {}),
    read,
    rows,
    value: model.value,
    choosable: several && !lock,
    ...(several && lock ? { locked: true } : {}),
    notice
  }
}
