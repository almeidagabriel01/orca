import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { SessionOptionDescriptor } from '../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  NativeChatSessionOptionPickers,
  type NativeChatSessionOptionPickersProps
} from '../../session/options/controls/NativeChatSessionOptionPickers'
import { NativeChatNineRouterNotice } from './NativeChatNineRouterNotice'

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

/** The model menu. On 9router it names only a model the chat picked, and warns when 9router is down. */
export function NativeChatComposerModelMenu({
  nineRouter,
  snapshot,
  ...picker
}: NativeChatSessionOptionPickersProps & { nineRouter: boolean }): React.JSX.Element {
  const t = useTranslate()
  const unpicked = t('agentPicker.effortDefault', 'Default')
  const shown = useMemo(
    () => (nineRouter ? withoutUnpickedModel(snapshot, unpicked) : snapshot),
    [nineRouter, snapshot, unpicked]
  )
  return (
    <>
      {nineRouter ? <NativeChatNineRouterNotice /> : null}
      <NativeChatSessionOptionPickers {...picker} snapshot={shown} />
    </>
  )
}
