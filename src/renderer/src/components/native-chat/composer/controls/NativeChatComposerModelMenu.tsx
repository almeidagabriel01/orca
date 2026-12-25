import { useTranslate } from '@/i18n/use-translate'
import {
  NativeChatSessionOptionPickers,
  type NativeChatSessionOptionPickersProps
} from '../../session/options/controls/NativeChatSessionOptionPickers'
import { NativeChatNineRouterNotice } from './NativeChatNineRouterNotice'

/** The model menu. On 9router, which picks model and account, it says so and still switches agents. */
export function NativeChatComposerModelMenu({
  nineRouter,
  ...picker
}: NativeChatSessionOptionPickersProps & { nineRouter: boolean }): React.JSX.Element {
  const t = useTranslate()
  const { harnessSwitch, snapshot } = picker
  if (nineRouter && !harnessSwitch) {
    return <NativeChatNineRouterNotice besideMenu={false} />
  }
  return (
    <>
      {nineRouter ? <NativeChatNineRouterNotice besideMenu /> : null}
      <NativeChatSessionOptionPickers
        {...picker}
        {...(nineRouter && harnessSwitch
          ? {
              snapshot: snapshot.filter(({ category }) => category === 'model'),
              harnessSwitch: {
                ...harnessSwitch,
                targetModelLabel: t(
                  'components.native-chat.nineRouter.label',
                  'Model and account via 9router'
                )
              }
            }
          : {})}
      />
    </>
  )
}
