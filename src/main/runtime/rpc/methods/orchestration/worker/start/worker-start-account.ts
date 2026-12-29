// Which account a new worker runs on: the request's `--account`, else the starter's 9router, else
// the Claude account of the starting chat. The 9router itself picks the account and its ceilings.
import {
  AGENT_CHAT_SYSTEM_ACCOUNT,
  isAgentChatAccountChoice
} from '#shared/agent-launch/accounts/agent-chat-account-choice'
import {
  isNineRouterAgent,
  NINE_ROUTER_ACCOUNT_CHOICE,
  NINE_ROUTER_CLAUDE_AGENT,
  NINE_ROUTER_CODEX_AGENT
} from '#shared/nine-router/nine-router-contract'
import { projectAgentAccountChoice } from '#shared/agent-launch/choices/project-agent-launch-defaults'
import type { Repo } from '#shared/repository/repo-types'
import {
  chatLaunchAccountChoice,
  claudeChatAccountChoiceProblem,
  projectClaudeAccountChoice,
  projectClaudeAccountChoiceForWorktree
} from '../../../../../../claude-accounts/selection/claude-chat-account-choice'
import { getClaudeProfileRouter } from '../../../../../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { getStructuredAgentSessionHost } from '../../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  sessionCallerOf,
  type OrchestrationEntryCaller
} from '../../../../../orchestration/addressing/orchestration-caller-identity'
import { OrchestrationError } from '../../../../../orchestration/orchestration-error'
import type { OrcaRuntimeService } from '../../../../../orca-runtime'

/** A runtime with no store launches nothing, so it has no account to hand on. */
function optionalStore(runtime: OrcaRuntimeService) {
  try {
    return runtime.parts.host.requireStore()
  } catch {
    return undefined
  }
}

function starterChatRecord(caller: OrchestrationEntryCaller | undefined) {
  const session = sessionCallerOf(caller)
  return session && getStructuredAgentSessionHost()?.deps.store.getRecord(session.sessionId)
}

/** The starting chat's Claude account and the host's, read together before the start waits on
 *  anything. `own` is absent where the chat follows the host's. */
export type StarterClaudeAccount = { own: string | undefined; current: string; host: string }

/** Read from the chat's record, so a pick counts while its old process still runs. */
export function starterClaudeChatAccount(
  runtime: OrcaRuntimeService,
  caller: OrchestrationEntryCaller | undefined
): StarterClaudeAccount | undefined {
  const router = getClaudeProfileRouter()
  const record = starterChatRecord(caller)
  // A chat in WSL runs on its distro's account, and another agent's chat on that agent's.
  if (!router || record?.provider !== 'claude' || record.location.wslDistro !== null) {
    return undefined
  }
  const own = chatLaunchAccountChoice(optionalStore(runtime), record)
  const host = router.selectedProfile()?.accountId ?? AGENT_CHAT_SYSTEM_ACCOUNT
  const current = own ?? host
  // A removed or signed-out account starts nothing, so the start keeps today's account.
  return claudeChatAccountChoiceProblem(router, current) ? undefined : { own, current, host }
}

/** The account a chat or cloud worker in `project` takes from its starting chat. */
export function inheritedWorkerAccount(
  starter: StarterClaudeAccount,
  project: Pick<Repo, 'agentLaunchDefaults'> | null | undefined,
  cloud: boolean
): string | undefined {
  if (cloud) {
    // A project's own cloud account keeps its code there, and the 9router has no cloud.
    return projectAgentAccountChoice(project, 'claude') ||
      starter.current === NINE_ROUTER_ACCOUNT_CHOICE
      ? undefined
      : starter.current
  }
  // Following the host is left to follow it, unless the project's default would take over.
  return starter.own ?? (projectClaudeAccountChoice(project) ? starter.current : undefined)
}

/** The receipt's line for a worker on another account than its starting chat. `launched` is the
 *  account the start names; without one the project's default, else the host's, applies. */
export function workerAccountNote(
  starter: StarterClaudeAccount,
  project: Pick<Repo, 'agentLaunchDefaults'> | null | undefined,
  launched: string | undefined
): string | undefined {
  const runsOn = launched ?? projectClaudeAccountChoice(project) ?? starter.host
  return runsOn === starter.current
    ? undefined
    : `This start uses Claude account ${runsOn}, not this chat's account ${starter.current}: the worker does not follow the chat.`
}

/** Whether the chat or terminal starting a worker runs on the 9router right now. */
function starterRunsOnNineRouter(
  runtime: OrcaRuntimeService,
  caller: OrchestrationEntryCaller | undefined,
  from: string | undefined
): boolean {
  const store = optionalStore(runtime)
  const record = starterChatRecord(caller)
  if (record && chatLaunchAccountChoice(store, record) === NINE_ROUTER_ACCOUNT_CHOICE) {
    return true
  }
  const terminal = from ? runtime.parts.workers.getTerminalLaunch(from) : null
  if (!terminal) {
    return false
  }
  return (
    isNineRouterAgent(terminal.agent ?? undefined) ||
    (terminal.agent === 'claude' &&
      projectClaudeAccountChoiceForWorktree(store, terminal.worktreeId) ===
        NINE_ROUTER_ACCOUNT_CHOICE)
  )
}

export function resolveWorkerStartAccount<
  T extends { account?: string; agent?: string; from?: string; terminal?: string; on?: string }
>(
  {
    runtime,
    orchestrationCaller: caller
  }: { runtime: OrcaRuntimeService; orchestrationCaller?: OrchestrationEntryCaller },
  params: T
): { params: T; accountChoice?: string } {
  const { account } = params
  if (
    account !== undefined &&
    (!isAgentChatAccountChoice(account) || params.terminal || params.on)
  ) {
    throw new OrchestrationError(
      'invalid_argument',
      '--account takes a saved account id, system or 9router, on a new worker on this computer. No effects were applied.',
      { effectsApplied: false }
    )
  }
  // A reused agent keeps its own provider; a paired server decides by its own router.
  if (params.terminal || params.on) {
    return { params }
  }
  const accountChoice =
    account ??
    (starterRunsOnNineRouter(runtime, caller, params.from) ? NINE_ROUTER_ACCOUNT_CHOICE : undefined)
  if (accountChoice === NINE_ROUTER_ACCOUNT_CHOICE) {
    // Codex reaches the router only through its own agent; other agents have no router route.
    return params.agent === 'codex'
      ? { params: { ...params, agent: NINE_ROUTER_CODEX_AGENT }, accountChoice }
      : { params, accountChoice }
  }
  if (account !== undefined && account !== AGENT_CHAT_SYSTEM_ACCOUNT && params.agent !== 'claude') {
    throw new OrchestrationError(
      'invalid_argument',
      '--account <id> needs --agent claude. No effects were applied.',
      { effectsApplied: false }
    )
  }
  return { params, ...(accountChoice ? { accountChoice } : {}) }
}

/** The agent a terminal worker launches: the spawn adds the router's endpoint by agent id. */
export function terminalWorkerAgent<T extends string>(
  agent: T,
  accountChoice: string | undefined
): T | typeof NINE_ROUTER_CLAUDE_AGENT {
  if (accountChoice === undefined) {
    return agent
  }
  if (agent === 'claude' && accountChoice === NINE_ROUTER_ACCOUNT_CHOICE) {
    return NINE_ROUTER_CLAUDE_AGENT
  }
  if (agent === 'claude') {
    throw new OrchestrationError(
      'invalid_argument',
      '--account only applies to a Claude chat worker; add --surface chat.'
    )
  }
  return agent
}
