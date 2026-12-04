import { useMemo } from 'react'
import { shallow } from 'zustand/shallow'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { useAppStore } from '@/store/index'
import type { AppState } from '@/store/types'
import { useTranslate } from '@/i18n/use-translate'
import {
  agentCliUpdateRows,
  type AgentCliUpdateGroup,
  type AgentCliHostStatuses
} from '../status-bar/updates/AgentCliUpdateList'

const NAMES_BY_CATALOG = new WeakMap<
  AppState['runtimeEnvironments'],
  Readonly<Record<string, string>>
>()
const NO_HOST_NAMES: Readonly<Record<string, string>> = Object.freeze({})
let lastNames = NO_HOST_NAMES

/** Host names by id, built once per catalog array so unrelated store writes cost one lookup. */
function hostNames(state: AppState): Readonly<Record<string, string>> {
  const catalog = state.runtimeEnvironments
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

const NO_STATUSES: AgentCliHostStatuses = Object.freeze({})

/** Every host's offered or running CLI updates, this computer first, labelled once another host is added. */
export function useAgentCliUpdateGroups(): AgentCliUpdateGroup[] {
  const t = useTranslate()
  const hosts = useAppStore((s) => s.agentCliUpdates)
  const statuses = useAppStore(
    (state) => (state as AppState & { hostStatus?: AgentCliHostStatuses }).hostStatus ?? NO_STATUSES
  )
  const names = useAppStore(hostNames)
  const pairedClient = isPairedWebClientWindow()
  return useMemo((): AgentCliUpdateGroup[] => {
    const keys = new Set([...hosts.keys(), ...Object.keys(statuses)])
    if (!pairedClient) {
      keys.add('')
      Object.keys(names).forEach((key) => keys.add(key))
    }
    const showHostHeadings = [...keys].some((key) => key !== '')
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
              ? t('agentCliUpdate.thisComputer', 'This computer')
              : (names[hostKey] ?? hostKey)
        }
      })
  }, [hosts, statuses, names, pairedClient, t])
}
