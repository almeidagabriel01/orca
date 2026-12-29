import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { useHostSetting } from '@/components/settings/host-scope/use-host-setting'
import { onCloudWorkersSettingChanged } from '@/app-shell/ipc-events/runtime-events/runtime-client-events'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { useAppStoreKeyWhen } from '@/store/use-app-store-keys'
import { AGENT_SESSION_CLOUD_WORKERS_RUNTIME_CAPABILITY } from '#shared/agent-session/capabilities/agent-session-runtime-capabilities'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { subscribeToNothing } from '#shared/collections/subscribe-to-nothing'
import { toRuntimeExecutionHostId } from '#shared/execution-host/execution-host'
import { nativeChatCloudWorkersOn } from './native-chat-cloud-workers-state'

const NOT_WRITTEN_HERE = (): void => undefined

/** Whether this chat's agent may start cloud workers. Without a `sessionId` it asks nothing.
 *  A server's setting is read only for a chat with no choice of its own, and again when that
 *  server says it changed. */
export function useNativeChatCloudWorkers(
  target: RuntimeClientTarget,
  sessionId: string | undefined
): { supported: boolean; on: boolean | undefined; retry: () => void } {
  const supported =
    useStructuredAgentSessionHostCapabilityState(
      sessionId ? target : null,
      AGENT_SESSION_CLOUD_WORKERS_RUNTIME_CAPABILITY
    ) === 'supported'
  const feed = useMemo(() => getStructuredAgentSessionStatusFeed(target), [target])
  useEffect(() => (supported ? feed.activate() : undefined), [supported, feed])
  const subscribe = useCallback(
    (listener: () => void) =>
      sessionId ? feed.subscribeSession(sessionId, listener) : subscribeToNothing(),
    [feed, sessionId]
  )
  const chosen = useSyncExternalStore(subscribe, () =>
    sessionId ? feed.getSnapshot().get(sessionId)?.cloudWorkers : undefined
  )
  const localDefault = useAppStoreKeyWhen(
    Boolean(sessionId),
    'settings',
    (settings) => settings?.orchestrationCloudWorkersEnabled,
    undefined
  )
  const { setting, retry } = useHostSetting({
    owner: target,
    available: supported && chosen === undefined,
    settingKey: 'orchestrationCloudWorkersEnabled',
    localSettings: { orchestrationCloudWorkersEnabled: localDefault },
    updateLocalSettings: NOT_WRITTEN_HERE,
    // Only read here, so no write can fail.
    updateFailedMessage: ''
  })
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  useEffect(
    () =>
      environmentId
        ? onCloudWorkersSettingChanged(retry, toRuntimeExecutionHostId(environmentId))
        : undefined,
    [environmentId, retry]
  )
  const byDefault = setting.state === 'ready' ? setting.value : undefined
  return { supported, on: nativeChatCloudWorkersOn(supported, chosen, byDefault), retry }
}
