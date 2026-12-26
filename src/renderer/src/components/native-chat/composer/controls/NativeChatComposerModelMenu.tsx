import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { SessionOptionDescriptor } from '../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  NativeChatSessionOptionPickers,
  type NativeChatSessionOptionPickersProps
} from '../../session/options/controls/NativeChatSessionOptionPickers'
import { NINE_ROUTER_ACCOUNT_CHOICE } from '../../../../../../shared/nine-router/nine-router-contract'
import type { NativeChatAccountControl } from '../../session/options/structured/use-structured-chat-account'
import { NativeChatNineRouterNotice } from './NativeChatNineRouterNotice'
import { useNativeChatComposerAccount } from './use-native-chat-composer-account'

/** 9router picks the model unless the chat does, so the agent's own default is not what runs. */
function withoutUnpickedModel(
  snapshot: SessionOptionDescriptor[],
  placeholder: string
): SessionOptionDescriptor[] {
  return snapshot.map((option) =>
    option.category === 'model' &&
    option.kind.type === 'select' &&
    !option.fallbackModel &&
    (option.valueSource === 'default' || option.valueSource === 'unknown')
      ? { ...option, valueSource: 'unknown', kind: { ...option.kind, placeholder } }
      : option
  )
}

type ModelMenuProps = Omit<NativeChatSessionOptionPickersProps, 'account'>

/** The composer's one button for agent, account and model. On 9router it names only a model the chat
 *  picked, and warns when 9router is down. */
export function NativeChatComposerModelMenu({
  chatAccount,
  snapshot,
  ...picker
}: ModelMenuProps & { chatAccount: NativeChatAccountControl | undefined }): React.JSX.Element {
  const t = useTranslate()
  const unpicked = t('agentPicker.effortDefault', 'Default')
  const nineRouter =
    chatAccount?.choice === NINE_ROUTER_ACCOUNT_CHOICE && !picker.harnessSwitch?.pendingSwitch
  const shown = useMemo(
    () => (nineRouter ? withoutUnpickedModel(snapshot, unpicked) : snapshot),
    [nineRouter, snapshot, unpicked]
  )
  return (
    <>
      {nineRouter ? <NativeChatNineRouterNotice /> : null}
      {chatAccount && picker.agent ? (
        <AccountModelMenu
          {...picker}
          agent={picker.agent}
          snapshot={shown}
          chatAccount={chatAccount}
        />
      ) : (
        <NativeChatSessionOptionPickers {...picker} snapshot={shown} />
      )}
    </>
  )
}

function AccountModelMenu({
  chatAccount,
  ...picker
}: ModelMenuProps & {
  agent: string
  chatAccount: NativeChatAccountControl
}): React.JSX.Element {
  const account = useNativeChatComposerAccount({
    agent: picker.agent,
    control: chatAccount,
    harnessSwitch: picker.harnessSwitch
  })
  return (
    <>
      <NativeChatSessionOptionPickers {...picker} account={account} />
      {account.dialog}
    </>
  )
}
