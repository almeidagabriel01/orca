import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import { useMemo, useState } from 'react'
import { isMobileTuiAgentEnabled } from '../../../agents/mobile-tui-agents'
import {
  NEW_WORKTREE_BLANK_AGENT,
  newWorktreeAgentOptionFor,
  resolveNewWorktreeAgentSelection,
  type NewWorktreeAgentOption,
  type NewWorktreeRuntimeSettings
} from './new-worktree-agent-selection'
import { MOBILE_AGENT_CATALOG as NEW_WORKTREE_AGENT_OPTIONS } from '../../../agents/mobile-agent-catalog'
import type { WorkspaceAgentDetection } from './use-new-workspace-execution-target'

const UNVERIFIED_AGENTS = new Set<string>()

export type WorkspaceAgentPicker = {
  options: NewWorktreeAgentOption[]
  selectedId: string
  confirmSelection: () => void
  notice?: string
  retry?: () => void
}

export function useNewWorkspaceAgentSelection(args: {
  visible: boolean
  runtimeSettings: NewWorktreeRuntimeSettings | null
  /** The project's own default agent, over the host's. */
  projectDefaultAgent?: NewWorktreeRuntimeSettings['defaultTuiAgent']
  /** Still being read, and never read before: they name the default agent. */
  settingsPending: boolean
  detection: WorkspaceAgentDetection
  /** The agent picked last time: null when none was, undefined until that is read. */
  lastAgentId: string | null | undefined
}): {
  selectedAgent: NewWorktreeAgentOption
  setSelectedAgent: (agent: NewWorktreeAgentOption) => void
  setAgentOverridden: (overridden: boolean) => void
  selectAgent: (agent: NewWorktreeAgentOption) => void
  picker: WorkspaceAgentPicker
  canCreateWithAgent: boolean
  /** Shown on the form's Agent row while no agent can be chosen yet. */
  formNotice?: string
} {
  const t = useMobileTranslation()
  const runtimeSettings =
    args.projectDefaultAgent && args.runtimeSettings
      ? { ...args.runtimeSettings, defaultTuiAgent: args.projectDefaultAgent }
      : args.runtimeSettings
  const { ids: installed, failed, unconfirmed, retry } = args.detection
  const [selectedAgentState, setSelectedAgent] =
    useState<NewWorktreeAgentOption>(NEW_WORKTREE_BLANK_AGENT)
  const [overridden, setAgentOverridden] = useState(false)
  const [fromLastPick, setFromLastPick] = useState(false)
  // The project's own default goes before the agent last used elsewhere.
  const agentOverriddenState = overridden && !(fromLastPick && args.projectDefaultAgent)
  const [lastAgentRead, setLastAgentRead] = useState(false)
  // Only an explicit pick starts before the computer has named its default.
  const ids = args.settingsPending && !agentOverriddenState ? null : installed
  const resolution = resolveNewWorktreeAgentSelection({
    visible: args.visible,
    selectedAgent: selectedAgentState,
    agentOverridden: agentOverriddenState,
    runtimeSettings,
    // An explicit pick outlives a pending check; only the automatic pick waits for the answer.
    detectedAgentIds: ids ?? (agentOverriddenState ? null : UNVERIFIED_AGENTS)
  })
  if (!lastAgentRead && args.lastAgentId !== undefined) {
    setLastAgentRead(true)
    if (args.lastAgentId) {
      setSelectedAgent(newWorktreeAgentOptionFor(args.lastAgentId))
      setAgentOverridden(true)
      setFromLastPick(true)
    }
  }
  const disabled = args.runtimeSettings?.disabledTuiAgents
  const blankLabel = t('components.newWorktreeAgentSelection.blankTerminal', 'Blank terminal')
  const blankAgent = useMemo(
    () => ({ ...NEW_WORKTREE_BLANK_AGENT, label: blankLabel }),
    [blankLabel]
  )
  // The model catalog depends on this list. Typing doesn't change which agents are installed.
  const options = useMemo(
    () => [
      ...NEW_WORKTREE_AGENT_OPTIONS.filter(
        (agent: NewWorktreeAgentOption) =>
          agent.id !== '__blank__' &&
          !unconfirmed &&
          installed?.has(agent.id) === true &&
          isMobileTuiAgentEnabled(agent.id, disabled)
      ),
      blankAgent
    ],
    [blankAgent, disabled, installed, unconfirmed]
  )
  // After a failed check only Blank terminal can start: a kept pick isn't confirmed on this target.
  const canStartBlank = ids !== null || resolution.agentOverridden
  const canCreateWithAgent =
    resolution.selectedAgent.id === '__blank__'
      ? canStartBlank || runtimeSettings?.defaultTuiAgent === 'blank'
      : ids !== null && !unconfirmed
  const notice = failed
    ? t('components.newWorktreeModal.agentDetectionFailed', 'Couldn’t check installed agents')
    : ids === null || unconfirmed
      ? t('components.newWorktreeModal.agentDetectionPending', 'Checking installed agents…')
      : undefined
  return {
    selectedAgent:
      resolution.selectedAgent.id === '__blank__' ? blankAgent : resolution.selectedAgent,
    setSelectedAgent,
    setAgentOverridden,
    selectAgent: (agent) => {
      setSelectedAgent(agent)
      setAgentOverridden(true)
      setFromLastPick(false)
    },
    picker: {
      options,
      selectedId: canCreateWithAgent ? resolution.selectedAgent.id : '',
      confirmSelection: () => {
        setSelectedAgent(resolution.selectedAgent)
        setAgentOverridden(true)
        setFromLastPick(false)
      },
      notice,
      retry: failed ? retry : undefined
    },
    canCreateWithAgent,
    formNotice: canCreateWithAgent ? undefined : notice
  }
}
