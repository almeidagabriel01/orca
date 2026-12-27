import { createHash } from 'node:crypto'
import {
  claudeAccountIdentityKey,
  type ClaudeAccountIdentity
} from '#shared/claude-account-identity'

/** One login, without the email its identity holds; null when it names nobody. */
export function cloudAccountKey(identity: ClaudeAccountIdentity): string | null {
  const key = claudeAccountIdentityKey(identity)
  return key && createHash('sha256').update(key).digest('hex')
}
