import { TEXT_ACTION_DEFAULT_MODEL } from '../../../../shared/agent-launch/picker/agent-launch-picker-text-action'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type {
  SessionOptionDescriptor,
  SessionOptionSelectChoice
} from '../../../../shared/native-chat/input/native-chat-session-options'

export function argumentsOwnedRow(
  id: string,
  label: string,
  category: SessionOptionDescriptor['category'],
  t: Translate = translate
): SessionOptionDescriptor {
  return {
    id,
    label,
    category,
    kind: {
      type: 'select',
      choices: [
        {
          value: 'arguments',
          label: t('agentPicker.setByArguments', 'Set by your Arguments')
        }
      ],
      currentValue: 'arguments'
    },
    valueSource: 'default',
    transport: 'agent-session',
    settable: false
  }
}

/** Clearing Effort keeps the selected model, so its default is that model's inherited effort.
 *  Why short: it sits in the effort row beside every level; its name still says what it inherits. */
export function textEffortDefaultChoice(
  kind: {
    choices: readonly { value: string; label: string }[]
    defaultValue: string
  },
  t: Translate = translate
): SessionOptionSelectChoice {
  const effort = kind.choices.find((choice) => choice.value === kind.defaultValue)?.label
  const short = t('settings.sourceControl.actionModel.effortDefault', 'Default')
  return {
    value: TEXT_ACTION_DEFAULT_MODEL,
    label: effort
      ? t('agentPicker.sameAsTextDefault', 'Same as default · {{value0}}', {
          value0: effort
        })
      : short,
    shortLabel: short
  }
}
