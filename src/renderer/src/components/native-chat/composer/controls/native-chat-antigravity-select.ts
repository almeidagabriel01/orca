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
import type { NativeChatAccountSwitch } from '../../session/options/structured/use-structured-chat-account'
import type { SwitchRow } from './native-chat-agent-switch-rows'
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

/** An account pick. An agy chat follows the host's selection, so selecting moves it at its next send.
 *  `turnRunning`: the host refused only because a turn runs. */
export async function switchToRow(
  row: SwitchRow,
  stopRunning: boolean,
  accountSwitch: NativeChatAccountSwitch,
  selectAntigravity: ((accountId: string) => Promise<boolean>) | undefined
): Promise<'turnRunning' | null> {
  if (row.agent === 'antigravity') {
    if (stopRunning) {
      await accountSwitch.stop?.().catch(() => null)
    }
    if (row.agySelect) {
      await selectAntigravity?.(row.agySelect)
    }
    return null
  }
  const outcome = await accountSwitch.switchTo(row.target, stopRunning)
  return outcome === 'turnRunning' ? 'turnRunning' : null
}
