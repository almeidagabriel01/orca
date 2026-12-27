import { useMemo } from 'react'
import { shallow } from '@/store/shallow'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { AppState } from '@/store/types'
import { useTranslate } from '@/i18n/use-translate'
import {
  agentCliUpdateRows,
  type AgentCliUpdateGroup
} from '../status-bar/updates/AgentCliUpdateList'

const NAMES_BY_CATALOG = new WeakMap<
  AppState['runtimeEnvironments'],
  Readonly<Record<string, string>>
>()
const NO_HOST_NAMES: Readonly<Record<string, string>> = Object.freeze({})
let lastNames = NO_HOST_NAMES

/** Host names by id, built once per catalog array so unrelated store writes cost one lookup. */
function hostNames(catalog: AppState['runtimeEnvironments']): Readonly<Record<string, string>> {
  let names = NAMES_BY_CATALOG.get(catalog)
  if (!names) {
    const built = Object.fromEntries(
      catalog.map((environment) => [environment.id, environment.name])
    )
    // Equal names keep one object, so a catalog change that keeps every name (a last-used time) re-renders no reader.
    names = shallow(built, lastNames) ? lastNames : built
    NAMES_BY_CATALOG.set(catalog, names)
  }
  lastNames = names
  return names
}

/** Every host's offered or running CLI updates, this computer first, labelled once another host is added. */
export function useAgentCliUpdateGroups(): AgentCliUpdateGroup[] {
  const t = useTranslate()
  const hosts = useAppStoreKey('agentCliUpdates')
  const statuses = useAppStoreKey('hostStatus')
  const names = useAppStoreKey('runtimeEnvironments', hostNames)
  const pairedClient = isPairedWebClientWindow()
  // A browser has no CLIs of its own; its server's are the only ones it lists.
  const webServerName = useAppStoreKey('runtimeEnvironments', (runtimeEnvironments) =>
    isPairedWebClientWindow() ? runtimeEnvironments[0]?.name : undefined
  )
  return useMemo((): AgentCliUpdateGroup[] => {
    const keys = new Set([...hosts.keys(), ...Object.keys(statuses)])
    if (!pairedClient) {
      keys.add('')
      Object.keys(names).forEach((key) => keys.add(key))
    }
    const showHostHeadings = webServerName !== undefined || [...keys].some((key) => key !== '')
    return [...keys]
      .sort((a, b) => (a === '' ? -1 : b === '' ? 1 : 0))
      .map((hostKey) => {
        const host = hosts.get(hostKey)
        const rows = host ? agentCliUpdateRows(hostKey, host) : []
        return {
          hostKey,
          rows,
          updated: host?.updated,
          status: statuses[hostKey]?.state ?? (rows.length > 0 ? undefined : 'unknown'),
          label: !showHostHeadings
            ? null
            : hostKey === ''
              ? (webServerName ?? t('agentCliUpdate.thisComputer', 'This computer'))
              : (names[hostKey] ?? hostKey)
        }
      })
  }, [hosts, statuses, names, pairedClient, webServerName, t])
}
