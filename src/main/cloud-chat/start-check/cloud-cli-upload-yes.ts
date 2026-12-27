import { readFile, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { isFileMissing } from '#shared/errors/errno-code'
import { parseJsonWithoutByteOrderMark } from '#shared/text/byte-order-mark'
import { isPlainRecord } from '#shared/validation/plain-record'
import { resolveClaudeGlobalConfigFileAsync } from '../../claude/configuration/claude-folder-trust-file-async'
import { toClaudeTrustKey } from '../../claude/configuration/claude-folder-trust-file'
import { claudeCloudConfigDir } from '../launch/claude-cloud-config-dir'

/**
 * Whether the account's Claude Code may already upload one of `folders` without asking: someone once
 * answered "Yes" in a terminal. Reads only that flag and never writes. A file it can't make sense of
 * counts as a yes.
 */
export async function claudeMayUploadUnasked(
  accountHome: string,
  folders: readonly string[]
): Promise<boolean> {
  // The machine's own account keeps the file beside `~/.claude`, every other one inside its folder.
  const configDir = claudeCloudConfigDir(accountHome)
  const file = await resolveClaudeGlobalConfigFileAsync({
    env: configDir ? { CLAUDE_CONFIG_DIR: configDir } : {},
    homeDir: homedir(),
    style: process.platform === 'win32' ? 'win32' : 'posix'
  })
  let config: unknown
  try {
    config = parseJsonWithoutByteOrderMark(await readFile(file, 'utf8'))
  } catch (error) {
    // Not logged: a parse error quotes the file.
    return !isFileMissing(error)
  }
  if (!isPlainRecord(config)) {
    return true
  }
  const { projects } = config
  if (projects === undefined) {
    return false
  }
  if (!isPlainRecord(projects)) {
    return true
  }
  const style = process.platform === 'win32' ? 'win32' : 'posix'
  for (const folder of folders) {
    const real = await realpath(folder).catch(() => folder)
    for (const path of [resolve(folder), real]) {
      const entry = projects[toClaudeTrustKey(path, style)]
      if (entry === undefined) {
        continue
      }
      if (!isPlainRecord(entry)) {
        return true
      }
      const answer = entry.hasAgreedToCloudUpload
      if (answer !== undefined && answer !== false) {
        return true
      }
    }
  }
  return false
}
