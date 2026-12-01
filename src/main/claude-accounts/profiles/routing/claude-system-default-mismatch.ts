import { isSameClaudeLogin } from '../../sign-in/claude-account-folder'
import type { ClaudeProfileRouter } from './claude-profile-router'

/** Compare pre-routing terminals against the selection; null means no account is selected. */
export function claudeSystemDefaultRunsAnotherAccount(router: ClaudeProfileRouter): boolean | null {
  const profile = router.selectedProfile()
  if (!profile) {
    return null
  }
  const selected = router.accountLogin(profile.accountId) ?? router.savedAccount(profile.accountId)
  const systemDefault = router.systemDefaultLogin(5_000)
  return !selected || !systemDefault || !isSameClaudeLogin(selected, systemDefault)
}
