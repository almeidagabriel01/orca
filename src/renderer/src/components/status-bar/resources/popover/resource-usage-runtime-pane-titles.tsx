import React from 'react'
import type { useAppStore } from '@/store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'

type RuntimePaneTitles = ReturnType<typeof useAppStore.getState>['runtimePaneTitlesByTabId']
export const RuntimePaneTitlesContext = React.createContext<RuntimePaneTitles>({})

/** One store selection for every live-titled label; only those labels read it. */
export function RuntimePaneTitlesProvider({
  children
}: {
  children: React.ReactNode
}): React.JSX.Element {
  // oxlint-disable-next-line app-store-performance/no-whole-hot-map-selector -- one selection serves every live-titled label in the open panel; a change re-renders only those labels.
  const titles = useAppStoreKey('runtimePaneTitlesByTabId')
  return (
    <RuntimePaneTitlesContext.Provider value={titles}>{children}</RuntimePaneTitlesContext.Provider>
  )
}
