import { createContext, use, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  agentPickerOpeningAgent,
  listAgentPickerEntries
} from '#shared/agent-launch/picker/agent-launch-picker-listing'
import {
  acceptAgentPickerArguments,
  applyAgentPickerEdit,
  type AgentPickerEdit
} from '#shared/agent-launch/picker/agent-launch-picker-edits'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '#shared/agent-launch/picker/agent-launch-picker'
import { AgentLaunchInstallPrompt } from '../../../../../agent/launch-setup/AgentLaunchInstallPrompt'
import type { AgentLaunchPickerDropdownProps } from '../../../../../agent/AgentLaunchPickerDropdown'
import { useRetiredAgentPickerDrafts } from '../../../../../agent/AgentLaunchPickerMenu'
import { AgentLaunchPickerPane } from '../../../../../agent/AgentLaunchPickerPane'
import { optionEdit } from '../../../../../agent/AgentLaunchSetupFooter'
import type { AgentLaunchSetupPanelProps } from '../../../../../agent/AgentLaunchSetupPanel'
import {
  AgentPickerCatalogStatus,
  AgentPickerModelSkeleton
} from '../../../../../agent/picker-catalog/AgentPickerCatalogStatus'
import { chatUnavailableLabel } from '../../../../../agent/launch-menu/agent-menu-row-presentation'
import { AgentPickerRefreshModelsButton } from '../../../../../agent/picker-catalog/AgentPickerRefreshModelsButton'
import { piModelProviderDetail } from '../../../../../agent/agent-launch-model-label'
import { agentLaunchSetupModelRows } from '../../../../../agent/agent-launch-setup-option-rows'
import {
  useAgentLaunchSetupState,
  useDemandSetupModelEfforts
} from '../../../../../agent/agent-launch-setup-state'
import {
  duplicateResultDetails,
  setupRowKey,
  useAgentPickerSearch
} from '../../../../../agent/agent-picker-search-rows'
import type { NativeChatComposerAccount } from '../../../../composer/controls/use-native-chat-composer-account'
import type {
  AgentPickerChoice,
  CustomChatTab
} from '../../../../../agent/agent-picker-search-rows'
import { searchCustomChatModels } from './custom-chat-model-search'
import { SwitcherCustomChatPanel } from './SwitcherCustomChatPanel'
import { SwitcherAgentsPanel, type SwitcherAgent } from './SwitcherAgentsPanel'
import { SwitcherMenuFrame } from './SwitcherMenuFrame'
import { SwitcherModelOptions } from './SwitcherModelOptions'
import { SwitcherModelsPanel } from './SwitcherModelsPanel'
import { NineRouterControlContext } from './nine-router-control-context'
import { SwitcherNineRouterPanel } from './SwitcherNineRouterPanel'
import { SwitcherResults } from './SwitcherResults'

type Agent = AgentPickerEntry['agent']

type MenuState = {
  query: string
  setQuery: (query: string) => void
  account: NativeChatComposerAccount
  agents: readonly SwitcherAgent[]
  /** 9router picks the model until the chat does, so none of the list's is in use. */
  routed: boolean
  /** The agent the next message runs on 9router, whether or not the chat picked a model. */
  routedAgent: string | undefined
  customChats: readonly AgentPickerChoice[]
  openAgent: (agent: string) => void
  leaveCustomChat: () => void
  close: () => void
  pickAccount: React.ComponentProps<typeof SwitcherResults>['onPickAccount']
}
const MenuContext = createContext<MenuState | null>(null)
const NO_IDS: ReadonlySet<string> = new Set()
const NO_CHOICES: readonly AgentPickerChoice[] = []

/** The composer's agents with their accounts beside the open one's models; looking changes nothing. */
export function ChatSwitcherMenu({
  account,
  onNotePick,
  ...props
}: AgentLaunchPickerDropdownProps & {
  account: NativeChatComposerAccount
  onNotePick: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { entries, agent, onPaneChange, onSearchQueryChange } = props
  useRetiredAgentPickerDrafts(entries, props.draftScope, 'select')
  const [query, setQueryState] = useState('')
  const opening = agentPickerOpeningAgent(entries, agent, props.keptAgent)
  const [paneAgent, setPaneAgent] = useState<Agent | null>(opening)
  const customChats = props.choices ?? NO_CHOICES
  // Undefined until the person opens an agent: the chat's own custom agent shows first.
  const [customPane, setCustomPane] = useState<string | null>()
  const customTab = customChats.find(
    (choice): choice is CustomChatTab =>
      choice.customChat !== undefined &&
      (customPane === undefined ? choice.checked === true : choice.id === customPane)
  )
  // Carries a search pick into another agent's pane, so a slow save can't show a stale model.
  const [searchPick, setSearchPick] = useState<AgentPickerDraft>()
  const setQuery = (next: string): void => {
    setQueryState(next)
    onSearchQueryChange?.(next)
  }
  const pane =
    entries.find((entry) => entry.agent === paneAgent) ??
    entries.find((entry) => entry.agent === opening) ??
    entries[0]
  const show = (next: Agent, picked?: AgentPickerDraft): void => {
    setSearchPick(picked)
    setCustomPane(null)
    setPaneAgent(next)
    setQuery('')
    onPaneChange(next)
  }
  const agents: SwitcherAgent[] = (
    pane ? listAgentPickerEntries(entries, '', [pane.agent, props.keptAgent, agent]) : []
  ).map((entry) => {
    const disabledReason = props.agentDisabledReason?.(entry)
    return {
      agent: entry.agent,
      label: entry.label,
      ...(disabledReason ? { disabledReason } : {})
    }
  })
  for (const { id, label, icon, checked } of customChats) {
    agents.push({ agent: id, label, icon, custom: { checked: checked === true } })
  }
  const openAgent = (next: string): void => {
    const custom = customChats.find((choice) => choice.id === next)
    if (custom?.customChat) {
      setCustomPane(custom.id)
      setQuery('')
      return
    }
    // Its models aren't known yet, so opening it is picking it.
    if (custom) {
      custom.onSelect()
      return
    }
    const entry = entries.find((candidate) => candidate.agent === next)
    if (entry) {
      show(entry.agent)
    }
  }
  const running = pane && pane.agent === account.selectedAgent ? account.view(pane.agent) : null
  // Why the selected agent, not the open one: searching from another tab must not list its models.
  const selected = account.view(account.selectedAgent)
  const onRouter = selected.rows.some((row) => row.nineRouter && row.value === selected.value)
  const menu: MenuState = {
    routed:
      !props.value?.choices.model &&
      Boolean(running?.rows.some((row) => row.nineRouter && row.value === running.value)),
    routedAgent: onRouter ? account.selectedAgent : undefined,
    query,
    setQuery,
    account,
    agents: agents.filter((item) => !item.disabledReason && !item.custom),
    customChats,
    openAgent,
    leaveCustomChat: () => setCustomPane(null),
    close: props.onClose,
    pickAccount: (next, row) => {
      onNotePick()
      openAgent(next)
      account.pick(next, row, props.onClose)
    }
  }
  return (
    <SwitcherMenuFrame
      query={query}
      searching={query.trim().length > 0}
      onQueryChange={setQuery}
      inputRef={props.searchInputRef}
      searchTrailing={
        pane && !customTab ? (
          <AgentPickerRefreshModelsButton entry={pane} disabled={props.disabled} />
        ) : null
      }
      agents={
        <SwitcherAgentsPanel
          agents={agents}
          open={customTab?.id ?? pane?.agent ?? ''}
          account={account}
          loading={props.loadingAgents}
          onOpen={openAgent}
          onNotePick={onNotePick}
          onClose={props.onClose}
        />
      }
      footer={props.footer}
      onClose={props.onClose}
    >
      {customTab && !query.trim() ? (
        <SwitcherCustomChatPanel
          chat={customTab}
          disabled={props.disabled}
          busy={Boolean(props.optionWriteInFlight)}
          effortDefault={props.effortDefault}
          onClose={props.onClose}
        />
      ) : pane ? (
        // oxlint-disable-next-line react/jsx-no-constructed-context-values -- its one reader re-renders with the menu anyway
        <MenuContext value={menu}>
          <AgentLaunchPickerPane
            // Why keyed: each agent's pane owns its own kept setup.
            key={pane.agent}
            {...props}
            Panel={ChatSwitcherPane}
            entry={pane}
            searchPick={searchPick?.agent === pane.agent ? searchPick : undefined}
            onShowAgent={show}
            onSearchQueryChange={setQuery}
            onSearchMatches={ignoreMatches}
            frame={asIs}
            searchSlot={null}
            effortSlot={null}
          />
        </MenuContext>
      ) : props.loadingAgents ? null : (
        <p role="status" className="p-3 text-xs text-muted-foreground">
          {t('auto.components.tab.bar.QuickLaunchButton.e518f544b1', 'No agents detected')}
        </p>
      )}
    </SwitcherMenuFrame>
  )
}

const ignoreMatches = (): void => {}
const asIs = (pane: React.ReactNode): React.ReactNode => pane

/** One agent's draft as the menu's right side: its models, or every agent's results. */
function ChatSwitcherPane(props: AgentLaunchSetupPanelProps): React.JSX.Element | null {
  const t = useTranslate()
  const menu = use(MenuContext)
  const router = use(NineRouterControlContext)
  const { entry, draft, getDraft, disabled, search, browsing = false } = props
  const busy = Boolean(props.optionWriteInFlight)
  const state = useAgentLaunchSetupState(entry, draft, disabled, props.effortDefault ?? true)
  const currentModel = menu?.routed ? undefined : state.currentModel
  useDemandSetupModelEfforts(entry, currentModel)
  const { searching, results, agentResults } = useAgentPickerSearch(search, menu?.query ?? '')
  if (!menu) {
    return null
  }
  const automaticAgent = router?.status.autoModel ? menu.routedAgent : undefined
  if (searching) {
    const details = duplicateResultDetails(results, t)
    return (
      <SwitcherResults
        query={menu.query}
        disabled={disabled || busy}
        account={menu.account}
        accountAgents={menu.agents}
        notice={props.modelListHeader}
        agents={[
          ...agentResults.map((found) => ({
            key: `agent\u0000${found.agent}`,
            agent: found.agent,
            label: found.label,
            // Listed without a surface only when its version is too old to chat.
            ...(found.surfaces.length
              ? {}
              : { disabled: true, detail: chatUnavailableLabel('too-old', t) }),
            onPick: (close: boolean) => search?.onPickAgent(found, close)
          })),
          ...menu.customChats
            .filter((choice) => choice.matches?.(menu.query))
            .map(({ id, label, icon }) => ({
              key: id,
              agent: id,
              label,
              icon,
              onPick: () => menu.openAgent(id)
            }))
        ]}
        models={[
          ...results
            .filter((setup) => setup.entry.agent !== automaticAgent)
            .map((setup) => {
              const effort = setup.choices.options?.effort
              const level = setup.model.efforts.find((choice) => choice.value === effort)
              return {
                key: setupRowKey(setup),
                agent: setup.entry.agent,
                label: [setup.model.label, level?.label].filter(Boolean).join(' · '),
                detail: piModelProviderDetail(setup.entry, setup.model) ?? details.get(setup),
                legacy: setup.model.isLegacy,
                current:
                  !effort &&
                  setup.entry.agent === search?.current?.agent &&
                  setup.model.id === search.current.model,
                onPick: (close: boolean) => {
                  menu.leaveCustomChat()
                  menu.setQuery('')
                  search?.onPick(setup, close)
                }
              }
            }),
          ...searchCustomChatModels(menu.customChats, menu.query).map(
            ({ chat, model, detail }) => ({
              key: `${chat.id}\u0000${model.id}`,
              agent: chat.id,
              icon: chat.icon,
              label: `${model.label} · ${chat.label}`,
              detail,
              current: chat.checked && model.id === chat.customChat.model,
              onPick: (close: boolean) => {
                menu.openAgent(chat.id)
                if (!busy && !(chat.checked && model.id === chat.customChat.model)) {
                  chat.customChat.onPick(model)
                }
                if (close) {
                  menu.close()
                }
              }
            })
          )
        ]}
        onPickAccount={menu.pickAccount}
      />
    )
  }
  if (!entry.surfaces.length) {
    return (
      <div className="min-w-0 flex-1 p-1.5">
        <AgentLaunchInstallPrompt entry={entry} />
      </div>
    )
  }
  if (router && automaticAgent === entry.agent) {
    return <SwitcherNineRouterPanel {...router} />
  }
  const edit = (change: AgentPickerEdit): void => {
    const kept = getDraft()
    if (kept && !busy) {
      props.onDraftChange(applyAgentPickerEdit(entry, kept, change), change.kind)
    }
  }
  const { rows, legacyRows, details } = agentLaunchSetupModelRows(
    entry.agent,
    state.models,
    currentModel,
    '',
    true,
    state.modelInArguments
  )
  const defaultRow = `${entry.agent}-default`
  const listsNone = !state.hasModels && !state.catalogPending && rows.length === 0
  const pick = (id: string, close: boolean): void => {
    const kept = getDraft()
    if (!kept || busy) {
      return
    }
    const running = !browsing && id === currentModel
    // Enter on the model in use only confirms what the chat has.
    if (running && close) {
      props.onUse(acceptAgentPickerArguments(entry, kept))
      return
    }
    if (running && rows.some((row) => row.id === id && row.unlisted)) {
      return
    }
    const patch = id === defaultRow ? {} : { model: id }
    props.onPickModel?.(applyAgentPickerEdit(entry, kept, { kind: 'choice', patch }), close)
  }
  const options = browsing ? [] : state.optionRows
  return (
    <SwitcherModelsPanel
      models={
        listsNone
          ? [
              {
                id: defaultRow,
                label: t('agentPicker.useAgentDefault', '{{agent}} default', {
                  agent: entry.label
                })
              }
            ]
          : [...rows, ...legacyRows].map(({ id, label }) => {
              const detail = piModelProviderDetail(entry, { id, label }) ?? details.get(id)
              return { id, label, ...(detail ? { detail } : {}) }
            })
      }
      current={browsing ? undefined : listsNone ? defaultRow : currentModel}
      disabled={state.modelDisabled}
      busy={busy}
      status={
        <>
          {!state.catalogMessage ? null : state.catalogPending ? (
            <AgentPickerModelSkeleton label={state.catalogMessage} />
          ) : (
            <AgentPickerCatalogStatus
              entry={entry}
              message={state.catalogMessage}
              retryable={state.catalogRetryable}
            />
          )}
          {props.modelListHeader}
        </>
      }
      options={
        options.length ? (
          <SwitcherModelOptions
            options={options}
            // The panel shows the save, and `edit` waits for it.
            pendingIds={NO_IDS}
            onSet={(row, value) => {
              const change = optionEdit(entry, row, value, currentModel)
              if (change) {
                edit(change)
              }
            }}
          />
        ) : null
      }
      onPick={pick}
    />
  )
}
