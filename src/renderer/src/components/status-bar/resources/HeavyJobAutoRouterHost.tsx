import { Suspense } from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  hasRunHostPreference,
  isHeavyAutoOverflowOn
} from '../../../../../shared/execution-host/project-run-host-preference'

const HeavyJobAutoRouter = lazyWithRetry(() =>
  import('./HeavyJobAutoRouter').then((module) => ({ default: module.HeavyJobAutoRouter }))
)

/** Loads and runs the heavy-job router while a "Run on" preference is saved or overflow is on. */
export function HeavyJobAutoRouterHost(): React.JSX.Element | null {
  const enabled = useAppStoreKey(
    'settings',
    (settings) => hasRunHostPreference(settings) || isHeavyAutoOverflowOn(settings)
  )
  return enabled ? (
    <Suspense fallback={null}>
      <HeavyJobAutoRouter />
    </Suspense>
  ) : null
}
