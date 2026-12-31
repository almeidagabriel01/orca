import { cliLoginLabel } from '#shared/agent-accounts/cli-login-label'
import { useMemo } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useTranslate } from '@/i18n/use-translate'
import { useAgentDetectionTargetForWorktree } from '@/lib/agent-session/launch/inventory/useAgentDetectionTarget'
import { useFloatingNewTabEnvironmentId } from '@/store/workspaces/floating/use-floating-workspace-host'
import { useHostProviderAccounts } from '../../native-chat/composer/controls/host-claude-chat-accounts'
import { useHostAgentAccountLabels } from '../../native-chat/composer/controls/host-agent-account-labels'
import {
  NINE_ROUTER_ACCOUNT_CHOICE,
  NINE_ROUTER_CODEX_LABEL,
  NINE_ROUTER_LABEL
} from '#shared/nine-router/nine-router-contract'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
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
  const floatingEnvironmentId = useFloatingNewTabEnvironmentId(worktreeId)
  const owner = useMemo(
    () =>
      floatingEnvironmentId
        ? { kind: 'environment' as const, environmentId: floatingEnvironmentId }
        : accountOwnerForDetectionTarget(detection),
    [detection, floatingEnvironmentId]
  )
  const target = owner ?? LOCAL
  const snapshot = useHostProviderAccounts(target)
  const { antigravity } = useHostAgentAccountLabels(target, AGY_ONLY)
  const names = useAppStoreKey('settings', (settings) => settings?.accountNames)
  const ownLogin = cliLoginLabel('claude', t)
  return useMemo(
    () =>
      owner
        ? [
            ...newTabAccountRows({
              owner,
              claude:
                snapshot && !snapshot.failedProviders?.includes('claude') ? snapshot.claude : null,
              antigravity,
              names,
              ownLogin
            }),
            // 9router: a Claude chat the router steers; the account id is the launch choice.
            {
              agent: 'claude' as const,
              id: NINE_ROUTER_ACCOUNT_CHOICE,
              label: NINE_ROUTER_LABEL,
              owner
            },
            // The same router for Codex: always a terminal, since Codex chats have no router route.
            {
              agent: 'codex' as const,
              id: NINE_ROUTER_ACCOUNT_CHOICE,
              label: NINE_ROUTER_CODEX_LABEL,
              owner
            }
          ]
        : [],
    [owner, snapshot, antigravity, names, ownLogin]
  )
}
