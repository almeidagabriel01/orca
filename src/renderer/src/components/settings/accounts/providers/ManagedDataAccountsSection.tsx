import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type {
  ManagedDataAccountProvider,
  ManagedDataAccountsState
} from '../../../../../../shared/agent-accounts/managed-account-types'
import { Button } from '../../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '../../../ui/dialog'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { ProviderNotInstalledSection, useAgentCliPresence } from '../provider-not-installed'
import { providerSignInState } from '../../../../lib/provider-accounts/provider-cli-presence'
import { AccountNameInput, AccountRenameButton } from '../account-name-field'
import { AccountCard } from '../account-card'
import { SYSTEM_DEFAULT_ACCOUNT_NAME_KEY } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import { AccountRowActionButton, SavedAccountList } from '../provider-account-list'

type Snapshot = { opencode?: ManagedDataAccountsState; devin?: ManagedDataAccountsState }

export function ManagedDataAccountsSection({
  provider,
  target,
  hostLabel
}: {
  provider: ManagedDataAccountProvider
  target: RuntimeClientTarget
  hostLabel: string
}): React.JSX.Element {
  const t = useTranslate()
  const [state, setState] = useState<ManagedDataAccountsState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [removeId, setRemoveId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const cli = useAgentCliPresence(target)

  useEffect(() => {
    const controller = new AbortController()
    const requestTarget: RuntimeClientTarget = environmentId
      ? { kind: 'environment', environmentId }
      : { kind: 'local' }
    void callRuntimeRpc<Snapshot>(requestTarget, 'accounts.listData', undefined, {
      signal: controller.signal
    })
      .then((snapshot) => {
        if (!controller.signal.aborted) {
          setState(snapshot[provider] ?? null)
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      })
    return () => controller.abort()
  }, [provider, environmentId])

  async function refresh(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const snapshot = await callRuntimeRpc<Snapshot>(target, 'accounts.listData')
      setState(snapshot[provider] ?? null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  async function mutate(
    action: 'select' | 'remove' | 'rename',
    accountId: string | null,
    label?: string
  ): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      setState(
        await callRuntimeRpc<ManagedDataAccountsState>(target, `accounts.${action}Data`, {
          provider,
          accountId,
          ...(label === undefined ? {} : { label })
        })
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const command = `orca account add --agent ${provider}`
  const ownLogin = t('accounts.ownLogin', "This computer's login")
  const title =
    provider === 'opencode'
      ? t('auto.lib.agent.catalog.e7a4ca5103', 'OpenCode')
      : t('auto.lib.agent.catalog.fc80296033', 'Devin')
  // Saved accounts stay listed so they can still be removed.
  const noAccounts = state ? state.accounts.length === 0 : error !== null
  if (providerSignInState(cli.installed(provider), noAccounts) === 'not-installed') {
    return (
      <ProviderNotInstalledSection
        title={title}
        agent={provider}
        hostLabel={hostLabel}
        onCheckAgain={() => void cli.refresh()}
      />
    )
  }
  return (
    <SettingsGroup
      title={title}
      description={t(
        'accounts.managedData.description',
        'Add accounts by running this command in a terminal on the Orca host. Selection applies to new explicit agent launches on that host; direct SSH relay and Windows-hosted WSL launches use their own credentials.'
      )}
    >
      <div className="space-y-3 py-3">
        <code className="text-xs">{command}</code>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void window.api.ui
                .writeClipboardText(command)
                .then(() => setCopied(true))
                .catch((cause: unknown) => setError(String(cause)))
            }}
          >
            {copied
              ? t('accounts.managedData.copied', 'Copied')
              : t('accounts.managedData.add', 'Copy setup command')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              void refresh()
            }}
          >
            {t('accounts.managedData.refresh', 'Refresh accounts')}
          </Button>
        </div>
        {!state && !error && (
          <p className="text-xs text-muted-foreground">
            {t(
              'accounts.managedData.upgrade',
              'If accounts do not appear, update or restart the Orca host.'
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
      {state && (
        <div data-settings-row="" className="space-y-2 py-3">
          <AccountCard
            title={
              editingId === SYSTEM_DEFAULT_ACCOUNT_NAME_KEY ? (
                <AccountNameInput
                  t={t}
                  saved={state.systemDefaultLabel}
                  placeholder={ownLogin}
                  onDone={(label) => {
                    setEditingId(null)
                    // Blank restores "This computer's login".
                    if (label !== null) {
                      void mutate('rename', null, label)
                    }
                  }}
                />
              ) : (
                (state.systemDefaultLabel ?? ownLogin)
              )
            }
            active={state.activeAccountId === null}
            onSelect={
              editingId === SYSTEM_DEFAULT_ACCOUNT_NAME_KEY
                ? undefined
                : () => {
                    void mutate('select', null)
                  }
            }
            selectDisabled={busy || state.activeAccountId === null}
            actions={
              <AccountRenameButton
                t={t}
                disabled={busy}
                pending={false}
                onRename={() => setEditingId(SYSTEM_DEFAULT_ACCOUNT_NAME_KEY)}
              />
            }
          />
          <SavedAccountList
            accounts={state.accounts}
            resetKey={`${provider}:${environmentId ?? 'local'}`}
            t={t}
            getSearchText={(account) =>
              [account.label, ...account.integrations].filter(Boolean).join(' ')
            }
            renderAccount={(account) => {
              const isActive = state.activeAccountId === account.id
              const integrations = account.integrations.join(', ')
              const editing = editingId === account.id
              return (
                <AccountCard
                  key={account.id}
                  title={
                    editing ? (
                      <AccountNameInput
                        t={t}
                        saved={account.label}
                        onDone={(label) => {
                          setEditingId(null)
                          // The label is the account's only name, so a blank edit keeps it.
                          if (label) {
                            void mutate('rename', account.id, label)
                          }
                        }}
                      />
                    ) : (
                      account.label
                    )
                  }
                  active={isActive}
                  detail={
                    integrations ? <span className="truncate">{integrations}</span> : undefined
                  }
                  onSelect={
                    editing
                      ? undefined
                      : () => {
                          void mutate('select', account.id)
                        }
                  }
                  selectDisabled={busy || isActive}
                  actions={
                    <>
                      <AccountRenameButton
                        t={t}
                        disabled={busy}
                        pending={false}
                        onRename={() => setEditingId(account.id)}
                      />
                      <AccountRowActionButton
                        icon={<Trash2 className="size-3.5" />}
                        label={t('accounts.managedData.remove', 'Remove')}
                        disabled={busy}
                        destructive
                        onClick={(event) => {
                          event.stopPropagation()
                          setRemoveId(account.id)
                        }}
                      />
                    </>
                  }
                />
              )
            }}
          />
        </div>
      )}
      <Dialog
        open={removeId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemoveId(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('accounts.managedData.removeTitle', 'Remove managed account?')}
            </DialogTitle>
            <DialogDescription>
              {t(
                'accounts.managedData.removeDescription',
                'Stop agents using this profile first. Removal deletes its saved credentials and conversation data. Your system login stays unchanged.'
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveId(null)}>
              {t('accounts.managedData.cancel', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const id = removeId
                setRemoveId(null)
                if (id) {
                  void mutate('remove', id)
                }
              }}
            >
              {t('accounts.managedData.remove', 'Remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsGroup>
  )
}
