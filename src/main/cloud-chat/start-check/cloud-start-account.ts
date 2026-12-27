import { resolveAccountName } from '#shared/agent-accounts/account-names'
import { getAccountDisplayName } from '#shared/agent-accounts/managed-account-display-names'
import { AGENT_CHAT_SYSTEM_ACCOUNT } from '#shared/agent-launch/accounts/agent-chat-account-choice'
import { projectAgentAccountChoice } from '#shared/agent-launch/choices/project-agent-launch-defaults'
import type {
  AgentSessionCloudRun,
  CloudStartProblem
} from '#shared/agent-launch/cloud/cloud-run-contract'
import { isLegacyAgentSessionAccountHome } from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import {
  NINE_ROUTER_ACCOUNT_CHOICE,
  NINE_ROUTER_LABEL
} from '#shared/nine-router/nine-router-contract'
import { getClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { isSameClaudeLogin } from '../../claude-accounts/sign-in/claude-account-folder'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { claudeCloudConfigDir } from '../launch/claude-cloud-config-dir'
import { cloudAccountKey } from './cloud-account-key'
import { claudeLoginAt } from './cloud-run-account-problem'
import type { CloudStartRequest } from './cloud-start-check'

export type CloudStartAccount = Pick<AgentSessionCloudRun, 'account' | 'accountKey'> & {
  /** Saved as the chat's `accountChoice`: always a concrete one. */
  accountChoice: string
  /** Its folder, as saved in the chat's `accountHome`. The computer's default is `~/.claude`, whose
   *  state file is `~/.claude.json`. */
  accountHome: string
}

/** The project's account, else the one active now; it never falls back to another. */
export async function cloudStartAccount(
  runtime: Pick<OrcaRuntimeService, 'showRepo' | 'requireStore' | 'parts'>,
  request: Pick<CloudStartRequest, 'repo' | 'account'>
): Promise<{ ok: true; account: CloudStartAccount } | { ok: false; problem: CloudStartProblem }> {
  const repo = await runtime.showRepo(request.repo)
  const router = getClaudeProfileRouter()
  await router?.envReady
  const settings = runtime.requireStore().getSettings()
  const { structuredAccountHomes, structuredAgentLaunchEnv } = runtime.parts.chatHost

  /** Null when it is signed out, removed, or a route with no cloud of its own. */
  const signedIn = async (choice: string) => {
    if (choice === NINE_ROUTER_ACCOUNT_CHOICE) {
      return null
    }
    try {
      const home = await structuredAccountHomes.resolverFor('claude-cloud', '', 'identity')?.(
        { launchEnv: structuredAgentLaunchEnv('claude-cloud', settings) },
        undefined,
        choice
      )
      if (!home || !isLegacyAgentSessionAccountHome(home)) {
        return null
      }
      const login = await claudeLoginAt(claudeCloudConfigDir(home.path))
      return login && { login, accountHome: home.path }
    } catch {
      return null
    }
  }
  const labelOf = (choice: string, found: Awaited<ReturnType<typeof signedIn>>): string => {
    if (choice === NINE_ROUTER_ACCOUNT_CHOICE) {
      return NINE_ROUTER_LABEL
    }
    const known = router?.savedAccount(choice) ?? found?.login
    const displayName = resolveAccountName(settings.accountNames, 'claude', {
      email: known?.email,
      organization: known?.organizationUuid
    })
    return (
      getAccountDisplayName({ displayName, email: known?.email }) ??
      (choice === AGENT_CHAT_SYSTEM_ACCOUNT ? 'System default' : 'Removed account')
    )
  }

  const ofProject = projectAgentAccountChoice(repo, 'claude-cloud')
  const active = router?.selectedProfile()?.accountId ?? AGENT_CHAT_SYSTEM_ACCOUNT
  const accountChoice = ofProject ?? request.account ?? active
  const found = await signedIn(accountChoice)
  const label = labelOf(accountChoice, found)
  if (request.account && request.account !== accountChoice) {
    const requested = labelOf(request.account, await signedIn(request.account))
    return { ok: false, problem: { code: 'cloud_account_mismatch', account: label, requested } }
  }
  const accountKey = found && cloudAccountKey(found.login)
  if (!found || !accountKey) {
    return { ok: false, problem: { code: 'cloud_account_not_connected', account: label } }
  }
  const saved = router?.savedAccount(accountChoice)
  if (saved && !isSameClaudeLogin(saved, found.login)) {
    return { ok: false, problem: { code: 'cloud_account_changed', account: label } }
  }
  const source = ofProject ? 'project' : accountChoice === active ? 'active' : 'chosen'
  return {
    ok: true,
    account: {
      accountChoice,
      accountHome: found.accountHome,
      account: { label, source },
      accountKey
    }
  }
}
