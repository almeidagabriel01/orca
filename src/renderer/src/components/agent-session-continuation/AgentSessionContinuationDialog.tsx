import { useAgentPickerDraftScope } from '../agent/AgentLaunchSetupButton'
import { agentsOfferedForLaunch } from '@/lib/agent-session/launch/inventory/host-chat-program'
import { agentTabLaunchWorkspace } from '@/lib/agent-session/launch/new-tab/launch-agent-execution-context'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { withShownTerminalEffort } from '@/components/agent/launch-setup/agent-picker-shown-effort'
import { AgentLaunchPicker } from '@/components/agent/AgentLaunchPicker'
import { useComposerAgentPreferences } from '@/components/new-workspace/composer/use-composer-agent-preferences'
import {
  agentPickerFreshLaunchInputs,
  type AgentPickerDraft,
  type AgentPickerEntry
} from '#shared/agent-launch/picker/agent-launch-picker'
import { isTuiAgent } from '#shared/agent-launch/catalog/tui-agent-config'
import { useAgentMenuObservation } from '@/components/agent/launch-menu/use-new-tab-agent-menu-rows'
import {
  agentDetectionTargetForHost,
  useAgentDetectionTargetForWorktree
} from '@/lib/agent-session/launch/inventory/useAgentDetectionTarget'
import type { AgentLaunchSurface } from '@/lib/agent-session/launch/routing/agent-session-launch-plan'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { DialogCancel, DialogError } from '@/components/ui/dialog-parts'
import { useTranslate } from '@/i18n/use-translate'
import { getAgentCatalog, getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import {
  buildAgentSessionContinuationPrompt,
  hasFullAgentSessionContext,
  type AgentSessionContinuationContextMode,
  type AgentSessionContinuationRequest
} from '#shared/agent-session/conversation-context/agent-session-continuation'
import { launchAgentSessionContinuation } from '@/lib/agent-session/launch/continuation/launch-agent-session-continuation'
import type { HandoffContinuation } from '@/lib/agent-session/launch/continuation/handoff-continued-on'
import { showAgentSessionContinuationToast } from './AgentSessionContinuationToast'
import { useAppStore } from '@/store'
import { HandoffEnvironmentSection } from './HandoffEnvironmentField'
import { HandoffContextField } from './HandoffContextField'
import { HandoffStartReason } from './HandoffSourceChanges'
import { useHandoffEnvironment } from './use-handoff-environment'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { isTuiAgentEnabled } from '#shared/agent-launch/catalog/tui-agent-selection'
import type { TuiAgent } from '#shared/agent-launch/catalog/tui-agent'
import { isContinuationAgentAllowed } from './agent-session-continuation-selection'
import { resolveContinuationDestination } from './continuation-destination'

type AgentSessionContinuationDialogProps = {
  open: boolean
  request: AgentSessionContinuationRequest | null
  onOpenChange: (open: boolean) => void
  initialEnvironmentKey?: string
  /** Fires after the new session launched, so a host can step aside for the new tab; names where it
   *  went when that is another host. */
  onStarted?: (continuedOn: HandoffContinuation | null) => void
  /** Returns the keyboard after a cancel; a started session takes it itself. */
  onCancelAutoFocus?: () => void
}

const EMPTY_DISABLED_AGENTS: TuiAgent[] = []

export function AgentSessionContinuationDialog({
  open,
  request,
  onOpenChange,
  initialEnvironmentKey,
  onStarted,
  onCancelAutoFocus
}: AgentSessionContinuationDialogProps): React.JSX.Element {
  const t = useTranslate()
  const env = useHandoffEnvironment(open, request, initialEnvironmentKey)
  // The destination's request: agents are detected and launched where the session will run.
  const target = env.effectiveRequest
  const workspace = target
    ? agentTabLaunchWorkspace({
        worktreeId: target.worktreeId,
        workspaceExecutionHostId: target.executionHostId
      })
    : null
  const abortRef = useRef<AbortController | null>(null)
  const agentFieldRef = useRef<HTMLDivElement>(null)
  const cancelledRef = useRef(false)
  const settings = useAppStoreKey('settings')
  const [pick, setPick] = useState<{
    request: AgentSessionContinuationRequest | null
    agent: string
    surface?: AgentLaunchSurface
    draft?: AgentPickerDraft
    entry?: AgentPickerEntry
  } | null>(null)
  const worktreeDetectionTarget = useAgentDetectionTargetForWorktree(target?.worktreeId ?? null)
  const hostDetectionTarget = useMemo(
    () => agentDetectionTargetForHost(target?.executionHostId, target?.worktreeId),
    [target?.executionHostId, target?.worktreeId]
  )
  const detectionTarget = hostDetectionTarget ?? worktreeDetectionTarget
  const [contextPick, setContextPick] = useState<{
    request: AgentSessionContinuationRequest | null
    mode: AgentSessionContinuationContextMode
  } | null>(null)
  // One start's own token: a closed or reopened dialog no longer waits on a start it left behind.
  const [startingFor, setStartingFor] = useState<{
    request: AgentSessionContinuationRequest
  } | null>(null)
  if (!open) {
    if (pick) {
      setPick(null)
    }
    if (contextPick) {
      setContextPick(null)
    }
    if (startingFor) {
      setStartingFor(null)
    }
  }
  const pickedContextMode = contextPick?.request === request ? contextPick.mode : 'focused'
  const starting = open && startingFor?.request === request
  const [showStarting, setShowStarting] = useState(false)

  const observation = useAgentMenuObservation(
    workspace ? { workspace, launchCwd: target?.initialCwd } : null,
    open && Boolean(request),
    detectionTarget
  )
  const agentPreferences = useComposerAgentPreferences(observation, settings)
  const disabledAgents = agentPreferences.disabledTuiAgents ?? EMPTY_DISABLED_AGENTS
  const { detectedIds, detectionFailed } = observation.detection
  const detecting =
    detectedIds === null && !detectionFailed && !observation.detection.needsServerUpdate
  // Agents whose chat opens without their CLI are listed too; their rows decide what is pickable.
  const offered = workspace
    ? agentsOfferedForLaunch(useAppStore.getState(), workspace, detectedIds)
    : []
  const agents = getAgentCatalog().filter(
    (agent) =>
      isTuiAgentEnabled(agent.id, disabledAgents) &&
      isContinuationAgentAllowed(agent.id, request?.source.sourceAgent, request?.avoidSourceAgent)
  )
  const modelRows = observation.model.state === 'settled' ? observation.model.rows : []
  const pickable = agents
    .map((agent) => agent.id)
    .filter(
      (agent) =>
        offered.includes(agent) &&
        modelRows.some((row) => row.agent === agent && row.kind !== 'chat-unavailable')
    )
  const destination = resolveContinuationDestination({
    rows: modelRows,
    pick,
    request,
    pickable,
    detectedIds,
    defaultAgent: agentPreferences.defaultTuiAgent,
    selectionFor: observation.selectionFor,
    onPick: (agent) => setPick({ request, agent })
  })
  const destinationModel =
    observation.model.state === 'settled'
      ? {
          ...observation.model,
          rows: modelRows.filter(
            (row) =>
              destination.customAgentIds.has(row.agent) ||
              agents.some((agent) => agent.id === row.agent)
          )
        }
      : observation.model
  const rows = destinationModel.state === 'settled' ? destinationModel.rows : []
  // Why: the explanation must read the same host rows the picker shows, before the family filter.
  const openableRows =
    observation.model.state === 'settled'
      ? observation.model.rows.filter(
          (row) => row.kind !== 'chat-unavailable' && isTuiAgent(row.agent)
        )
      : []
  const onlySourceFamilyOffered =
    openableRows.length > 0 &&
    openableRows.every(
      (row) =>
        isTuiAgent(row.agent) &&
        !isContinuationAgentAllowed(
          row.agent,
          request?.source.sourceAgent,
          request?.avoidSourceAgent
        )
    )
  const preparing = request === null
  const controlsDisabled = preparing || detecting || starting
  const hasFullContext = target ? hasFullAgentSessionContext(target.source) : false
  // Another host cannot read this host's saved transcript, so it falls back to the latest status.
  const contextMode = hasFullContext ? pickedContextMode : 'focused'

  useLayoutEffect(() => {
    const field = agentFieldRef.current
    if (open && !controlsDisabled && document.activeElement === field) {
      field?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    }
  }, [open, controlsDisabled, destinationModel.state])

  useEffect(() => {
    const abort = open && request ? new AbortController() : null
    abortRef.current = abort
    return () => abort?.abort()
  }, [open, request])

  const draftScope = useAgentPickerDraftScope(request)

  useEffect(() => {
    if (!starting) {
      setShowStarting(false)
      return
    }
    // Why: local launches are often instant; defer the spinner so fast paths do not flicker.
    const timer = window.setTimeout(() => setShowStarting(true), 200)
    return () => window.clearTimeout(timer)
  }, [starting])

  const handleStart = async (): Promise<void> => {
    const launchChoice = destination.selection.choice
    if (!request || startDisabled || !destination.agent || !launchChoice) {
      return
    }
    const prompt = target && buildAgentSessionContinuationPrompt(target.source, contextMode)
    if (!target || !prompt) {
      return
    }
    const start = { request }
    // Aborts when the dialog closes or moves to another request; a sent launch still settles.
    const signal = abortRef.current?.signal
    setStartingFor(start)
    if (!(await env.prepareDestination())) {
      setStartingFor((current) => (current === start ? null : current))
      return
    }
    const launched = await launchAgentSessionContinuation({
      agent: destination.agent,
      prompt,
      worktreeId: target.worktreeId,
      workspaceExecutionHostId: target.executionHostId,
      groupId: target.groupId,
      initialCwd: target.initialCwd,
      launchChoice,
      ...(destination.draft
        ? agentPickerFreshLaunchInputs(
            destination.draft,
            {
              surface: launchChoice.route === 'terminal-tui' ? 'terminal' : 'chat',
              executionHostId: launchChoice.executionHostId
            },
            destination.entry
          )
        : {}),
      launchSource: request.launchSource,
      name: request.source.sourceTitle,
      ...(request.replacedSessionId ? { replacedSessionId: request.replacedSessionId } : {}),
      ...(request.cancelUsageLimitContinue
        ? { cancelUsageLimitContinue: request.cancelUsageLimitContinue }
        : {}),
      ...(destination.triggerLabel ? { agentLabel: destination.triggerLabel } : {}),
      onPromptDeliveredNotice: showAgentSessionContinuationToast,
      signal
    })
    setStartingFor((current) => (current === start ? null : current))
    // A late finish is reported by the launch's own owners, never by a dialog it no longer holds.
    if (launched && !signal?.aborted) {
      onOpenChange(false)
      onStarted?.(env.continuedOn(launched.sessionId))
    }
  }

  const sourceName = request?.source.sourceTitle?.trim()
  const sourceAgentLabel = request?.source.sourceAgent
    ? getAgentLabel(request.source.sourceAgent)
    : null
  const startDisabled =
    controlsDisabled ||
    env.startBlocked ||
    (agents.length === 0 && destination.choices.length === 0) ||
    !destination.agent ||
    !destination.selection.choice ||
    !destination.selection.ready
  const sourceLabel =
    sourceName || t('components.agentSessionContinuation.untitledSession', 'Current session')

  const agentStatus = preparing
    ? t('components.agentSessionContinuation.preparingContext', 'Preparing saved chat context…')
    : env.awaitingWorkspace
      ? t(
          'components.agentSessionContinuation.createWorkspaceToStart',
          'Create the workspace on {{host}} to start there.',
          { host: env.destinationLabel }
        )
      : detecting
        ? t(
            'components.agentSessionContinuation.detectingAgents',
            'Detecting Agents on this workspace host…'
          )
        : destinationModel.state === 'settled' &&
            rows.length === 0 &&
            destination.choices.length === 0 &&
            !detectionFailed
          ? onlySourceFamilyOffered && sourceAgentLabel
            ? t(
                'components.agentSessionContinuation.onlySourceFamilyDetected',
                'Only Agents sharing the usage limit with {{agent}} are available on this workspace host. Enable or install a different Agent.',
                { agent: sourceAgentLabel }
              )
            : t(
                'components.agentSessionContinuation.noAgents',
                'No enabled agents were detected on this workspace host.'
              )
          : null

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        cancelledRef.current = !nextOpen
        onOpenChange(nextOpen)
      }}
    >
      <DialogContent
        size="form"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          const field = agentFieldRef.current
          ;(field?.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? field)?.focus()
        }}
        onCloseAutoFocus={() => {
          if (cancelledRef.current) {
            onCancelAutoFocus?.()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {/* Opened from the footer host picker: the point is the place, not another agent. */}
            {initialEnvironmentKey && env.elsewhere
              ? t('components.agentSessionContinuation.continueOnHost', 'Continue on {{host}}', {
                  host: env.destinationLabel
                })
              : t(
                  'components.agentSessionContinuation.dialogTitleSentence',
                  'Hand off to another agent'
                )}
          </DialogTitle>
          <DialogDescription size="compact">
            {sourceAgentLabel
              ? t(
                  'components.agentSessionContinuation.metaWithAgent',
                  'From {{agent}} · {{session}} · original stays unchanged',
                  { agent: sourceAgentLabel, session: sourceLabel }
                )
              : t(
                  'components.agentSessionContinuation.meta',
                  '{{session}} · original stays unchanged',
                  { session: sourceLabel }
                )}
          </DialogDescription>
        </DialogHeader>

        {/* Where it runs comes first: the agent list below is detected on that host. */}
        <HandoffEnvironmentSection env={env} disabled={controlsDisabled} />

        <div
          className="grid min-w-0 gap-1.5 outline-none"
          ref={agentFieldRef}
          tabIndex={-1}
          role="group"
          aria-label={t('components.agentSessionContinuation.agent', 'Agent')}
        >
          <label className="text-[13px] font-medium">
            {t('components.agentSessionContinuation.agent', 'Agent')}
          </label>
          <AgentLaunchPicker
            draftScope={draftScope}
            disabled={controlsDisabled || env.awaitingWorkspace}
            model={destinationModel}
            worktreeId={target?.worktreeId}
            agent={
              env.awaitingWorkspace ? (request?.source.sourceAgent ?? null) : destination.agent
            }
            cli={env.awaitingWorkspace ? undefined : destination.selection.cli}
            triggerLabel={env.awaitingWorkspace ? undefined : destination.triggerLabel}
            triggerNamesAgent={!env.awaitingWorkspace && Boolean(destination.triggerLabel)}
            triggerIcon={env.awaitingWorkspace ? undefined : destination.triggerIcon}
            choices={destination.choices}
            value={destination.draft}
            defaultAgent={agentPreferences.defaultTuiAgent ?? null}
            onSetDefault={agentPreferences.onSetDefaultAgent}
            onPick={(agent, picked, entry) => {
              const draft = picked && entry ? withShownTerminalEffort(entry, picked) : picked
              setPick({ request, agent, surface: draft?.surface, draft, entry })
            }}
          />
          {agentStatus ? <p className="text-xs text-muted-foreground">{agentStatus}</p> : null}
          {detectionFailed && !preparing && !detecting ? (
            <DialogError>
              {t(
                'components.agentSessionContinuation.detectionFailed',
                'Could not detect Agents on this workspace host.'
              )}
            </DialogError>
          ) : null}
        </div>

        <HandoffContextField
          disabled={controlsDisabled}
          mode={contextMode}
          hasFullContext={hasFullContext}
          onChange={(mode) => setContextPick({ request, mode })}
        />

        <DialogFooter
          start={
            env.sourceChanges.state.kind === 'dirty' && env.elsewhere ? (
              <HandoffStartReason host={env.destinationLabel} />
            ) : undefined
          }
        >
          <DialogCancel>{t('components.native-chat.question.cancel', 'Cancel')}</DialogCancel>
          <Button
            type="button"
            size="sm"
            disabled={startDisabled}
            onClick={() => void handleStart()}
          >
            {showStarting ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {starting
              ? t('components.agentSessionContinuation.starting', 'Starting…')
              : t('components.agentSessionContinuation.startSessionSentence', 'Start session')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
