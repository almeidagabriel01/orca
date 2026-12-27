import { homedir } from 'node:os'
import { cloudAccountKey } from './cloud-account-key'
// Only these two: the rest of the account code would load into every cloud chat's bridge.
import {
  claudeStateLogin,
  readClaudeStateObjectAsync,
  type ClaudeFolderLogin
} from '../../claude-accounts/sign-in/claude-state-login'
import { resolveClaudeGlobalConfigFileAsync } from '../../claude/configuration/claude-folder-trust-file-async'

/** The login `claude` uses with this CLAUDE_CONFIG_DIR; without one, the computer's default. */
export async function claudeLoginAt(
  configDir: string | undefined
): Promise<ClaudeFolderLogin | null> {
  const stateFile = await resolveClaudeGlobalConfigFileAsync({
    env: { CLAUDE_CONFIG_DIR: configDir },
    homeDir: homedir(),
    style: process.platform === 'win32' ? 'win32' : 'posix'
  })
  const read = async () => {
    const state = await readClaudeStateObjectAsync(stateFile)
    return state.kind === 'parsed' && state.value ? claudeStateLogin(state.value) : null
  }
  // A file replaced during the first read shows up in the second.
  return (await read()) && read()
}

/** Whether `claude`, run with exactly this CLAUDE_CONFIG_DIR, may touch a cloud run that started on
 *  `accountKey`; null when it may. Ask before every start, read, answer and bring-back. A login that
 *  can't be read is a problem too. Runs in the bridge as well: no Electron, no chat record. */
export async function cloudRunAccountProblem(
  configDir: string | undefined,
  accountKey: string
): Promise<'cloud_account_not_connected' | 'cloud_account_changed' | null> {
  const login = await claudeLoginAt(configDir)
  if (!login) {
    return 'cloud_account_not_connected'
  }
  return cloudAccountKey(login) === accountKey ? null : 'cloud_account_changed'
}
