import { customChatEffort } from '@/components/agent/picker-catalog/custom-chat-picker'
import type { CustomChatTab } from '@/components/agent/agent-picker-search-rows'
import { useTranslate } from '@/i18n/use-translate'
import { customChatModelDetails } from './custom-chat-model-search'
import { SwitcherModelOptions } from './SwitcherModelOptions'
import { SwitcherModelsPanel } from './SwitcherModelsPanel'

const NO_IDS: ReadonlySet<string> = new Set()

/** A custom chat agent's models; it has no launch profile, so its picks skip the setup draft. */
export function SwitcherCustomChatPanel({
  chat,
  disabled = false,
  busy = false,
  effortDefault,
  onClose
}: {
  chat: CustomChatTab
  disabled?: boolean
  busy?: boolean
  effortDefault?: boolean
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { model, effort, models, live, onPick, modelDisabled } = chat.customChat
  const details = customChatModelDetails(models)
  const current = models.find((item) => item.id === model)
  const canEdit = Boolean(chat.checked) && !disabled && (!live || Boolean(live.effort?.settable))
  const options = !chat.checked
    ? []
    : live?.effort
      ? [{ ...live.effort, settable: canEdit }]
      : customChatEffort(current, effort, { disabled: !canEdit, effortDefault }, t)
  return (
    <SwitcherModelsPanel
      models={models.map(({ id, label }) => ({ id, label, detail: details.get(id) }))}
      current={chat.checked ? model : undefined}
      disabled={disabled || modelDisabled}
      busy={busy}
      options={
        options.length ? (
          <SwitcherModelOptions
            options={options}
            pendingIds={NO_IDS}
            onSet={(_row, value) => {
              if (!canEdit || busy || typeof value !== 'string') {
                return
              }
              if (live) {
                live.onEffort(value)
              } else if (current) {
                onPick(current, value)
              }
            }}
          />
        ) : null
      }
      onPick={(id, close) => {
        const picked = models.find((item) => item.id === id)
        if (!picked || busy || disabled) {
          return
        }
        if (!chat.checked || id !== model) {
          onPick(picked)
        }
        if (close) {
          onClose()
        }
      }}
    />
  )
}
