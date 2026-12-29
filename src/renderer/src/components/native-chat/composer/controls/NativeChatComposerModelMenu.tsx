import { use, useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { SessionOptionDescriptor } from '#shared/native-chat/input/native-chat-session-options'
import {
  NativeChatSessionOptionPickers,
  type NativeChatSessionOptionPickersProps
} from '../../session/options/controls/NativeChatSessionOptionPickers'
import { NINE_ROUTER_ACCOUNT_CHOICE } from '#shared/nine-router/nine-router-contract'
import type { NativeChatAccountControl } from '../../session/options/structured/use-structured-chat-account'
import { NativeChatNineRouterNotice } from './NativeChatNineRouterNotice'
import { NineRouterControlContext } from '../../session/options/controls/switcher-menu/nine-router-control-context'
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

/** In automatic mode the button names no model, effort or speed: the menu offers none to change. */
function asAutomatic(
  snapshot: SessionOptionDescriptor[],
  placeholder: string
): SessionOptionDescriptor[] {
  return snapshot.flatMap((option) => {
    if (option.category === 'thought_level' || option.category === 'model_config') {
      return []
    }
    return option.category === 'model' && option.kind.type === 'select'
      ? [
          {
            ...option,
            fallbackModel: undefined,
            valueSource: 'unknown',
            kind: { ...option.kind, placeholder }
          }
        ]
      : [option]
  })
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
  const autoModel = use(NineRouterControlContext)?.status.autoModel
  const automatic = t('components.native-chat.nineRouter.automatic', 'Automatic')
  const shown = useMemo(() => {
    if (!nineRouter) {
      return snapshot
    }
    return autoModel ? asAutomatic(snapshot, automatic) : withoutUnpickedModel(snapshot, unpicked)
  }, [nineRouter, autoModel, snapshot, automatic, unpicked])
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
