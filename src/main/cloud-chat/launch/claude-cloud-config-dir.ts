import { homedir } from 'node:os'
import { getClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import {
  claudeConfigDirEnvPatch,
  withoutInheritedClaudeConfigDir
} from '../../claude/structured/launch/claude-config-dir-pin'

/** The CLAUDE_CONFIG_DIR that makes `claude` use a chat's saved `accountHome`; undefined, which must
 *  mean unset, for the computer's default. Orca's own value never counts: it can change by the next
 *  start, and naming even the default folder makes Claude look for another sign-in. */
export function claudeCloudConfigDir(accountHome: string): string | undefined {
  return getClaudeProfileRouter()?.userConfigDir() === accountHome
    ? accountHome
    : claudeConfigDirEnvPatch(accountHome, { env: {} }).CLAUDE_CONFIG_DIR
}

/** `env` with `claude` on the login of `accountHome`, the one `cloudRunAccountProblem` reads: no other
 *  folder, credential store or, for the computer's default, HOME. */
export function claudeCloudEnv(
  accountHome: string,
  env: NodeJS.ProcessEnv
): Record<string, string> {
  const { CLAUDE_SECURESTORAGE_CONFIG_DIR: _store, ...own } = withoutInheritedClaudeConfigDir(env)
  const configDir = claudeCloudConfigDir(accountHome)
  return { ...own, ...(configDir ? { CLAUDE_CONFIG_DIR: configDir } : { HOME: homedir() }) }
}
