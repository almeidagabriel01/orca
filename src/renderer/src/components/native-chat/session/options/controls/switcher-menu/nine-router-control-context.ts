import { createContext } from 'react'
import type { NineRouterStatus, NineRouterStrategy } from '#shared/nine-router/nine-router-contract'

export type NineRouterControl = {
  status: NineRouterStatus
  setStrategy: (strategy: NineRouterStrategy) => void
  setAccountActive: (id: string, active: boolean) => void
}

/** The 9router's settings for the chat menu; null (nothing read) keeps the model list. */
export const NineRouterControlContext = createContext<NineRouterControl | null>(null)
