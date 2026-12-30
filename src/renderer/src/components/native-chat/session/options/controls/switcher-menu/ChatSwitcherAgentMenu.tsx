import { use, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { formatAgentTypeLabel } from '#shared/agent-status/presentation/agent-type-label'
import type {
  SessionOptionDescriptor,
  SessionOptionsCliUpdate,
  SessionOptionValue
} from '#shared/native-chat/input/native-chat-session-options'
import { nativeChatModelDuplicateNameDetails } from '#shared/native-chat/input/session-options/native-chat-model-duplicate-names'
import {
  nativeChatModelSearchMatcher,
  nativeChatModelSearchText
} from '#shared/native-chat/input/session-options/native-chat-model-search'
import {
  nativeChatSessionChoiceLabel,
  nativeChatSessionOptionActionLabel,
  nativeChatSessionOptionDisabledReason
} from '#shared/native-chat/input/session-options/native-chat-session-option-labels'
import { modelPickerSections } from '#shared/agent-session/options/model-catalog/legacy-agent-models'
import type { NativeChatComposerAccount } from '../../../../composer/controls/use-native-chat-composer-account'
import { resolveModelCliUpdatePrompt } from '#shared/native-chat/input/session-options/native-chat-model-cli-update'
import { NativeChatModelCliUpdatePrompt } from '../NativeChatModelCliUpdatePrompt'
import { sayNativeChatSessionOptionTranslated as say } from '../native-chat-session-option-labels-text'
import { SwitcherAgentsPanel } from './SwitcherAgentsPanel'
import { SwitcherMenuFrame } from './SwitcherMenuFrame'
import { SwitcherModelOptions } from './SwitcherModelOptions'
import { SwitcherModelsPanel } from './SwitcherModelsPanel'
import { NineRouterControlContext } from './nine-router-control-context'
import { SwitcherNineRouterPanel } from './SwitcherNineRouterPanel'
import { SwitcherResults } from './SwitcherResults'

/** The same menu for a chat that can't change agent: its accounts beside its own models. */
export function ChatSwitcherAgentMenu({
  agent,
  account,
  model,
  options,
  pendingIds,
  cliUpdate,
  onSet,
  onAction,
  onNotePick,
  onClose
}: {
  agent: string
  account: NativeChatComposerAccount
  model: SessionOptionDescriptor
  options: readonly SessionOptionDescriptor[]
  pendingIds: ReadonlySet<string>
  cliUpdate?: SessionOptionsCliUpdate
  onSet: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void
  onAction: (descriptor: SessionOptionDescriptor) => void
  onNotePick: () => void
  onClose: () => void
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const router = use(NineRouterControlContext)
  const view = account.view(agent)
  const automatic =
    router?.status.autoModel && view.rows.some((row) => row.nineRouter && row.value === view.value)
      ? router
      : null
  const { kind } = model
  const current =
    model.fallbackModel ??
    (kind.type === 'select' && model.valueSource !== 'unknown' ? kind.currentValue : undefined)
  const choices = useMemo(() => {
    const { rows, legacy } = modelPickerSections({
      models: kind.type === 'select' && !model.action ? kind.choices : [],
      current,
      query,
      expanded: true
    })
    return [...rows, ...(legacy?.rows ?? [])]
  }, [kind, model.action, current, query])
  const label = (choice: (typeof choices)[number]): string =>
    nativeChatSessionChoiceLabel(choice, say)
  const details = nativeChatModelDuplicateNameDetails(choices, label)
  const models = choices.map((choice) => ({
    id: choice.value,
    label: label(choice),
    legacy: choice.legacy,
    ...(details.has(choice.value) ? { detail: details.get(choice.value) } : {}),
    text: nativeChatModelSearchText([choice.value, label(choice), choice.description ?? ''])
  }))
  const matches = nativeChatModelSearchMatcher(query)
  const reason = model.settable
    ? null
    : nativeChatSessionOptionDisabledReason(model.disabledReason, say)
  const update = resolveModelCliUpdatePrompt(
    cliUpdate,
    new Set(kind.type === 'select' ? kind.choices.map((choice) => choice.value) : []),
    query
  )
  const updatePrompt =
    cliUpdate && update ? (
      <NativeChatModelCliUpdatePrompt match={update} cliUpdate={cliUpdate} density="switcher" />
    ) : null
  const agents = [{ agent, label: formatAgentTypeLabel(agent) }]
  const pick = (id: string, close: boolean): void => {
    onSet(model, id)
    if (close) {
      onClose()
    }
  }
  const busy = pendingIds.has(model.id)
  return (
    <SwitcherMenuFrame
      query={query}
      searching={matches !== null}
      onQueryChange={setQuery}
      onClose={onClose}
      agents={
        <SwitcherAgentsPanel
          agents={agents}
          open={agent}
          account={account}
          onOpen={() => {}}
          onNotePick={onNotePick}
          onClose={onClose}
        />
      }
    >
      {matches ? (
        <SwitcherResults
          query={query}
          agents={[]}
          models={(automatic ? [] : models)
            .filter((row) => matches(row.text))
            .map((row) => ({
              key: row.id,
              agent,
              label: row.label,
              legacy: row.legacy,
              ...(row.detail ? { detail: row.detail } : {}),
              current: row.id === current,
              disabled: !model.settable || busy,
              onPick: (close) => {
                setQuery('')
                pick(row.id, close)
              }
            }))}
          accountAgents={agents}
          account={account}
          notice={updatePrompt}
          onPickAccount={(_agent, row) => {
            onNotePick()
            setQuery('')
            account.pick(agent, row, onClose)
          }}
        />
      ) : automatic ? (
        <SwitcherNineRouterPanel {...automatic} />
      ) : !models.length && !model.action && !options.length ? null : (
        <SwitcherModelsPanel
          models={models}
          current={current}
          disabled={!model.settable}
          busy={busy}
          status={
            <>
              {reason ? (
                <p className="px-3 py-1.5 text-xs text-muted-foreground">{reason}</p>
              ) : null}
              {model.action ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={!model.settable}
                  className="w-full justify-start"
                  onClick={() => onAction(model)}
                >
                  {nativeChatSessionOptionActionLabel(model, say)}
                </Button>
              ) : null}
              {updatePrompt}
            </>
          }
          options={
            options.length ? (
              <SwitcherModelOptions
                options={options}
                pendingIds={pendingIds}
                onSet={onSet}
                onAction={onAction}
              />
            ) : null
          }
          onPick={pick}
        />
      )}
    </SwitcherMenuFrame>
  )
}
