import { getClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { claudeConfigDirEnvPatch } from '../../claude/structured/launch/claude-config-dir-pin'

/** The CLAUDE_CONFIG_DIR that makes `claude` use a chat's saved `accountHome`; undefined, which must
 *  mean unset, for the computer's default. Orca's own value never counts: it can change by the next
 *  start, and naming even the default folder makes Claude look for another sign-in. */
export function claudeCloudConfigDir(accountHome: string): string | undefined {
  return getClaudeProfileRouter()?.userConfigDir() === accountHome
    ? accountHome
    : claudeConfigDirEnvPatch(accountHome, { env: {} }).CLAUDE_CONFIG_DIR
}
