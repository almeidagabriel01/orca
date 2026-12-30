// The New workspace form's "Claude Cloud": whether it may start, which model runs, and the second
// step of a create, the chat on the workspace that was just made.
import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  CloudRunAccount,
  CloudRunSource,
  CloudStartProblem
} from '../../../src/shared/agent-launch/cloud/cloud-run-contract'
import type { StructuredAgentSessionCreateParams } from '../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-create'
import { modelChoicesOf, useHostTargetModelChoices } from '../bots/settings/use-bot-model-choices'
import type { CreatedWorkspace } from '../new-workspace/creation/runtime/use-new-workspace-setup-trust'
import { seedLauncherChatDraft } from '../new-workspace/creation/seed-launcher-chat-draft'
import {
  prepareMobileCloudChat,
  sendStructuredAgentSessionCreate
} from '../session/native-chat/agent-session/mobile-structured-agent-session-launch'
import { AGENT_SESSION_CREATE_MESSAGE_RUNTIME_CAPABILITY } from '../../../src/shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import { agentSessionRowId } from '../../../src/shared/agent-session/view/structured-agent-session-host-tab-id'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { checkMobileCloudStart, setMobileCloudCopyConsent } from './mobile-cloud-run-requests'
import { errorMessage } from '../../../src/shared/errors/error-message'

export type CloudStartTarget = { repoId: string; baseBranch?: string }

export type CloudStartState =
  | { kind: 'checking' }
  | { kind: 'ok'; account: CloudRunAccount; source: CloudRunSource }
  /** `account` is absent where the host's answer names none. */
  | { kind: 'problem'; problem: CloudStartProblem; account?: CloudRunAccount }
  | { kind: 'failed'; message: string }

/** A workspace that exists while its cloud chat doesn't yet. */
export type CloudPendingChat = {
  created: CreatedWorkspace
  /** Kept while the reply was lost, so the retry is the same create. */
  params?: StructuredAgentSessionCreateParams
  error: string
}

async function readStart(client: RpcClient, target: CloudStartTarget): Promise<CloudStartState> {
  try {
    const checked = await checkMobileCloudStart(client, target)
    return checked.ok
      ? { kind: 'ok', account: checked.account, source: checked.source }
      : { kind: 'problem', problem: checked.problem, account: checked.account }
  } catch (error) {
    return { kind: 'failed', message: errorMessage(error) }
  }
}

export function useMobileCloudRunForm(args: {
  client: RpcClient | null
  hostId: string | undefined
  /** False where the form can't offer it: an older host, a folder's or a group's form. */
  available: boolean
  target: CloudStartTarget | null
  /** The picked project: a chat that didn't start waits only there. */
  projectKey: string
  hostCapabilities: readonly string[] | undefined
}) {
  const { client, available, target } = args
  const [picked, setPicked] = useState(false)
  // No target is an SSH checkout or none yet: the row stays offered, and picking it moves to a usable one.
  const on = picked && available && target !== null
  const [launch, setLaunch] = useState<{ model?: string; effort?: string }>({})
  const [runSetup, setRunSetup] = useState(false)
  const [tick, setTick] = useState(0)
  const [answer, setAnswer] = useState<{ key: string; state: CloudStartState } | null>(null)
  const [held, setHeld] = useState<(CloudPendingChat & { projectKey: string }) | null>(null)
  const pending = held?.projectKey === args.projectKey ? held : null
  const repoId = target?.repoId
  const baseBranch = target?.baseBranch
  const key = `${repoId ?? ''}\n${baseBranch ?? ''}\n${tick}`
  const keyRef = useRef(key)
  keyRef.current = key

  useEffect(() => {
    if (!on || !client || !repoId) {
      return
    }
    let stale = false
    void readStart(client, { repoId, baseBranch }).then((state) => {
      if (!stale) {
        setAnswer({ key, state })
      }
    })
    return () => {
      stale = true
    }
  }, [on, client, repoId, baseBranch, key])

  const state: CloudStartState = answer?.key === key ? answer.state : { kind: 'checking' }

  const host = useHostTargetModelChoices(client, true, {
    agent: on ? 'claude' : null,
    worktree: undefined,
    scopeKey: 'claude-cloud',
    pickedModel: launch.model
  })
  const choices = modelChoicesOf(host, 'claude', {
    model: launch.model,
    options: launch.effort ? { effort: launch.effort } : {}
  })

  /** Asked again right before anything is made. A commit warning passes once it has been shown. */
  async function confirm(at: CloudStartTarget): Promise<'start' | 'ask-copy' | 'stop'> {
    if (!client) {
      return 'stop'
    }
    const warned =
      state.kind === 'problem' && state.problem.code === 'cloud_commits_not_pushed'
        ? state.problem.startCommit
        : null
    const next = await readStart(client, at)
    setAnswer({ key: keyRef.current, state: next })
    if (next.kind === 'ok') {
      return 'start'
    }
    if (next.kind === 'problem' && next.problem.code === 'cloud_copy_needs_owner') {
      return 'ask-copy'
    }
    const shown =
      next.kind === 'problem' &&
      next.problem.code === 'cloud_commits_not_pushed' &&
      next.problem.startCommit === warned
    return shown ? 'start' : 'stop'
  }

  /** The second step. `pending` says what exists and why when there is no chat. */
  async function startChat(
    created: CreatedWorkspace
  ): Promise<{ sessionId: string; taskTaken: boolean } | null> {
    if (!client) {
      return null
    }
    const retried = pending?.created.worktreeId === created.worktreeId ? pending : null
    const { task } = created
    const sendsTask =
      task?.delivery === 'submit' &&
      args.hostCapabilities?.includes(AGENT_SESSION_CREATE_MESSAGE_RUNTIME_CAPABILITY) === true
    const params =
      retried?.params ??
      prepareMobileCloudChat(
        created.worktreeId,
        'claude-cloud',
        {
          ...(choices?.modelId ? { model: choices.modelId } : {}),
          ...(choices?.effort?.value ? { effort: choices.effort.value } : {})
        },
        sendsTask ? task.text : undefined
      )
    const result = await sendStructuredAgentSessionCreate(client, 'claude-cloud', params)
    if (result.kind !== 'created') {
      setHeld({
        projectKey: args.projectKey,
        // A kept create sends the task it was made with.
        created: retried?.params ? retried.created : created,
        // After one lost reply the chat may exist, so even a refusal keeps the same create.
        ...(result.kind === 'unknown' || retried?.params ? { params } : {}),
        error: result.message
      })
      return null
    }
    setHeld(null)
    if (!task) {
      return { sessionId: result.sessionId, taskTaken: true }
    }
    // The task may have been edited since the kept create was made.
    const sent = params.firstMessage && (retried?.params ? retried.created.task : task)?.text
    const taskTaken =
      sent === task.text ||
      (await seedLauncherChatDraft(
        args.hostId,
        created.worktreeId,
        agentSessionRowId(result.sessionId),
        task.text
      ))
    return { sessionId: result.sessionId, taskTaken }
  }

  const answerCopy = useCallback(
    async (value: 'allowed' | 'denied', accountKey: string): Promise<void> => {
      if (!client || !repoId) {
        return
      }
      await setMobileCloudCopyConsent(client, { repoId, accountKey, value })
      setTick((current) => current + 1)
    },
    [client, repoId]
  )

  return {
    offered: available,
    on,
    setOn: (next: boolean) => {
      setPicked(next)
      if (!next) {
        setHeld(null)
      }
    },
    state,
    recheck: () => setTick((current) => current + 1),
    answerCopy,
    choices,
    pickModel: (model: string) => setLaunch({ model }),
    pickEffort: (effort: string) => setLaunch((current) => ({ ...current, effort })),
    runSetup,
    setRunSetup,
    confirm,
    startChat,
    pending,
    /** The problems that no press of Create can get past. */
    blocked:
      on &&
      !pending &&
      (state.kind === 'checking' ||
        state.kind === 'failed' ||
        (state.kind === 'problem' &&
          state.problem.code !== 'cloud_commits_not_pushed' &&
          state.problem.code !== 'cloud_copy_needs_owner'))
  }
}

export type MobileCloudRunForm = ReturnType<typeof useMobileCloudRunForm>
