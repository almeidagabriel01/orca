import { tmpdir } from 'node:os'
import { runProcess } from '@orca/process-host'
import { normalizeClaudeIdleRenewalMinutes } from '../../../shared/agent-accounts/claude/claude-idle-renewal-interval'
import type { ClaudeManagedAccount } from '../../../shared/agent-accounts/managed-account-types'
import { resolveClaudeCommandAsync } from '../../codex-cli/command'
import { getClaudeProfileRouter } from '../profiles/routing/claude-profile-installed-router'
import { applyClaudeEnvPatch } from '../runtime-auth/environment'
import { isClaudeLoginInUse } from './claude-login-processes'
import { createClaudeLoginRenewal, installClaudeLoginRenewal } from './claude-login-renewal'

const RUN_TIMEOUT_MS = 60_000
const TICK_MS = 60_000

export async function runClaude(home: string, systemDefault: boolean): Promise<{ output: string }> {
  const env = applyClaudeEnvPatch(
    { ...process.env },
    systemDefault ? {} : { CLAUDE_CONFIG_DIR: home },
    { stripAuthEnv: true }
  )
  delete env.ANTHROPIC_BASE_URL
  const result = await runProcess({
    program: await resolveClaudeCommandAsync(),
    // Safe mode keeps the sign-in but skips this login's hooks, plugins and MCP servers.
    args: [
      '-p',
      'ok',
      '--model',
      'haiku',
      '--safe-mode',
      '--tools',
      '',
      '--no-session-persistence'
    ],
    env,
    cwd: tmpdir(),
    input: '',
    timeoutMs: RUN_TIMEOUT_MS,
    maxOutputBytes: 16 * 1024
  })
  return { output: result.timedOut ? 'ETIMEDOUT' : `${result.stdout}\n${result.stderr}` }
}

/** The refresh-token owner (a Linux server) renews its saved accounts' lapsed logins on a timer. */
export function startClaudeIdleRenewal(deps: {
  minutes(): unknown
  accounts(): readonly ClaudeManagedAccount[]
  onRenewed(): void
}): void {
  // Why Linux only: a Mac follower must never spend a refresh token, and only /proc proves idleness.
  if (process.platform !== 'linux') {
    return
  }
  const minutes = (): number => normalizeClaudeIdleRenewalMinutes(deps.minutes())
  const renewal = createClaudeLoginRenewal({
    enabled: () => minutes() > 0,
    isLoginInUse: isClaudeLoginInUse,
    runClaude
  })
  installClaudeLoginRenewal(renewal)
  let checkedAt = 0
  let checking = false
  setInterval(() => {
    if (checking || minutes() === 0 || Date.now() - checkedAt < minutes() * 60_000) {
      return
    }
    checking = true
    checkedAt = Date.now()
    void (async () => {
      const router = getClaudeProfileRouter()
      let renewed = false
      for (const account of deps.accounts()) {
        // System default's login is not this account's to renew.
        if (
          !router ||
          account.managedAuthRuntime === 'wsl' ||
          router.coveredBySystemDefault(account.id)
        ) {
          continue
        }
        renewed = (await renewal.renew(router.accountHome(account.id))) === 'renewed' || renewed
      }
      if (renewed) {
        deps.onRenewed()
      }
    })()
      .catch(() => {})
      .finally(() => {
        checking = false
      })
  }, TICK_MS).unref()
}
