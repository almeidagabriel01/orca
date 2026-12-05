import type { ClaudeProfileRouter } from './claude-profile-router'
import type { ClaudeProfileDescriptor } from '../claude-profile-paths'
import type { ClaudeRuntimeAuthPreparation } from '../../runtime-auth/runtime-auth-types'

/** The host launch preparation for an already-routed profile and its checked home. */
export function claudeHostPreparation(
  router: Pick<ClaudeProfileRouter, 'systemDefaultHome' | 'launchEnv'>,
  profile: ClaudeProfileDescriptor | null,
  home: string | null,
  accountChoice?: string
): ClaudeRuntimeAuthPreparation {
  return {
    configDir: home ?? router.systemDefaultHome(),
    runtime: 'host',
    wslDistro: null,
    wslLinuxConfigDir: null,
    envPatch: router.launchEnv(accountChoice),
    provenance: home ? `profile:${profile?.accountId}` : 'system',
    readingAccount: {
      accountId: home && profile ? profile.accountId : null,
      runtime: 'host',
      wslDistro: null
    }
  }
}
