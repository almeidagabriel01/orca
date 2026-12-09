// Which account a new worker runs on: the request's `--account`, else the starter's 9router. Any
// other starter changes nothing. The 9router itself picks the account and applies its ceilings.
import {
  AGENT_CHAT_SYSTEM_ACCOUNT,
  isAgentChatAccountChoice
} from '../../../../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import {
  isNineRouterAgent,
  NINE_ROUTER_ACCOUNT_CHOICE,
  NINE_ROUTER_CLAUDE_AGENT,
  NINE_ROUTER_CODEX_AGENT
} from '../../../../../../../shared/nine-router/nine-router-contract'
import {
  chatLaunchAccountChoice,
  projectClaudeAccountChoiceForWorktree
} from '../../../../../../claude-accounts/selection/claude-chat-account-choice'
import { getStructuredAgentSessionHost } from '../../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  sessionCallerOf,
  type OrchestrationEntryCaller
} from '../../../../../orchestration/addressing/orchestration-caller-identity'
import { OrchestrationError } from '../../../../../orchestration/orchestration-error'
import type { OrcaRuntimeService } from '../../../../../orca-runtime'

/** Whether the chat or terminal starting a worker runs on the 9router right now. */
function starterRunsOnNineRouter(
  runtime: OrcaRuntimeService,
  caller: OrchestrationEntryCaller | undefined,
  from: string | undefined
): boolean {
  // A runtime with no store launches nothing, so it has no 9router to hand on.
  const store = (() => {
    try {
      return runtime.requireStore()
    } catch {
      return undefined
    }
  })()
  const session = sessionCallerOf(caller)
  const record = session && getStructuredAgentSessionHost()?.deps.store.getRecord(session.sessionId)
  if (record) {
    const choice = chatLaunchAccountChoice(store, record)
    if (choice === NINE_ROUTER_ACCOUNT_CHOICE) {
      return true
    }
  }
  const terminal = from ? runtime.getTerminalLaunch?.(from) : null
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
  if (account !== undefined) {
    if (!isAgentChatAccountChoice(account) || params.terminal || params.on) {
      throw new OrchestrationError(
        'invalid_argument',
        '--account takes a saved account id, system or 9router, on a new worker on this computer. No effects were applied.',
        { effectsApplied: false }
      )
    }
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
