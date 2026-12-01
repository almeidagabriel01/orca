import { selectAntigravityAccount } from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'
import {
  handleRunningAntigravityTerminalsAfterSelect,
  readAntigravityRunningSessionsPolicy
} from '@/lib/provider-accounts/antigravity-account-switch-sessions'
import {
  announceAntigravityAccountSwitch,
  announceAntigravityAccountSwitchFailure
} from '@/lib/provider-accounts/antigravity-account-switch-toasts'
import type { AntigravityAccountState } from '../../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

/** Selects a saved Antigravity account on the chat's host as Settings does, its agy terminals
 *  included; every agy chat follows at its next send. False when the host refused. */
export async function selectChatHostAntigravityAccount(
  owner: RuntimeClientTarget,
  previous: AntigravityAccountState | null,
  accountId: string
): Promise<boolean> {
  const target = { runtime: 'host' as const }
  try {
    const next = await selectAntigravityAccount(
      owner,
      target,
      accountId,
      readAntigravityRunningSessionsPolicy()
    )
    const handled = handleRunningAntigravityTerminalsAfterSelect({
      owner,
      target,
      previous,
      next,
      accountId
    })
    if (handled !== 'handled') {
      announceAntigravityAccountSwitch(next, accountId, true)
    }
    return true
  } catch (cause) {
    announceAntigravityAccountSwitchFailure(cause)
    return false
  }
}
