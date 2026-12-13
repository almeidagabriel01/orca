import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import type { AntigravityAccountState } from '../../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import { providerSignInState } from '../../../../lib/provider-accounts/provider-cli-presence'
import { AccountProvider } from '../account-provider'
import { ACCOUNTS_SECTION_IDS } from '../accounts-search'
import { ProviderNotInstalledNotice } from '../provider-not-installed'

/** Without agy and without a login there is nothing to manage; saved logins keep the section usable. */
export function agyCliCheck(options: {
  state: AntigravityAccountState | null
  agyInstalled: boolean | null
  hostSays: boolean
  agents: { refresh: () => unknown }
  run: (action: 'List') => unknown
}): { missing: boolean; recheck: () => void } {
  const { state, agyInstalled, hostSays, agents, run } = options
  const hasLogin = Boolean(state?.accounts.length || state?.currentAccount)
  return {
    missing: providerSignInState(agyInstalled, !hasLogin) === 'not-installed',
    recheck: () => {
      // An older host answers from its agent list, which a re-list alone doesn't refresh.
      if (!hostSays) {
        void agents.refresh()
      }
      void run('List')
    }
  }
}

/** The Antigravity provider collapsed to the not-installed notice. */
export function AntigravityNotInstalled({
  name,
  hostLabel,
  onCheckAgain
}: {
  name: string
  hostLabel: string
  onCheckAgain: () => void
}): React.JSX.Element {
  return (
    <AccountProvider
      id={ACCOUNTS_SECTION_IDS.antigravity}
      name={name}
      configured={false}
      title={
        <span className="flex items-center gap-2">
          <AgentIcon agent="antigravity" size={16} />
          {name}
        </span>
      }
    >
      <ProviderNotInstalledNotice
        agent="antigravity"
        hostLabel={hostLabel}
        onCheckAgain={onCheckAgain}
      />
    </AccountProvider>
  )
}
