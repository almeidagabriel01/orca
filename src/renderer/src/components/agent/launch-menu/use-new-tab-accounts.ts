import { useMemo } from 'react'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { useAgentDetectionTargetForWorktree } from '@/lib/agent-session/launch/inventory/useAgentDetectionTarget'
import { useHostProviderAccounts } from '../../native-chat/composer/controls/host-claude-chat-accounts'
import { useHostAgentAccountLabels } from '../../native-chat/composer/controls/host-agent-account-labels'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  accountOwnerForDetectionTarget,
  newTabAccountRows,
  type PickerAccount
} from './new-tab-account-rows'

const LOCAL: RuntimeClientTarget = { kind: 'local' }
const AGY_ONLY = ['antigravity']

/** The signed-in accounts of the host that owns the workspace in focus; read while the menu is open. */
export function useNewTabAccounts(worktreeId: string | null): PickerAccount[] {
  const t = useTranslate()
  const detection = useAgentDetectionTargetForWorktree(worktreeId)
  const owner = useMemo(() => accountOwnerForDetectionTarget(detection), [detection])
  const target = owner ?? LOCAL
  const snapshot = useHostProviderAccounts(target)
  const { antigravity } = useHostAgentAccountLabels(target, AGY_ONLY)
  const names = useAppStore((s) => s.settings?.accountNames)
  const ownLogin = t('accounts.ownLogin', "This computer's login")
  return useMemo(
    () =>
      owner
        ? newTabAccountRows({
            owner,
            claude:
              snapshot && !snapshot.failedProviders?.includes('claude') ? snapshot.claude : null,
            antigravity,
            names,
            ownLogin
          })
        : [],
    [owner, snapshot, antigravity, names, ownLogin]
  )
}
