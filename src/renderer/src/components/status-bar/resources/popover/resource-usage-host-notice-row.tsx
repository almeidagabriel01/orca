import React, { createContext, useContext, useState } from 'react'
import { Download, ServerOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { connectRuntimeHostAndReloadProjects } from '@/runtime/hosts/connections/runtime-environment-explicit-connect'
import { clearRecentRuntimeCompatibilityFailure } from '@/runtime/rpc/compatibility/runtime-compatibility-cache'

// Stripes read as "unknown"; an empty or zero cell would read as idle.
export const UNKNOWN_MEMORY_STYLE: React.CSSProperties = {
  backgroundImage:
    'repeating-linear-gradient(135deg, color-mix(in srgb, var(--status-warning) 45%, transparent) 0 3px, transparent 3px 6px)'
}

export const HOST_MARK = '\u0001'
/** Keeps a translated line's host on one line, so build-box never breaks at its hyphen. */
export function noWrapHost(text: string, host: string): React.ReactNode {
  const at = text.indexOf(HOST_MARK)
  return at === -1 ? (
    text
  ) : (
    <>
      {text.slice(0, at)}
      <span className="whitespace-nowrap">{host}</span>
      {noWrapHost(text.slice(at + 1), host)}
    </>
  )
}

/** Closes the Resource Manager, for a step that leaves it (Update server opens Settings). */
export const ResourcePopoverLeaveContext = createContext<() => void>(() => {})

/** A server that can't be sampled: one line in its own section, with its one next step. */
export function HostProblemRow({
  problem,
  environmentId,
  hostLabel
}: {
  problem: 'unreachable' | 'update-required'
  environmentId: string
  hostLabel: string
}): React.JSX.Element {
  const t = useTranslate()
  const leave = useContext(ResourcePopoverLeaveContext)
  const [connecting, setConnecting] = useState(false)
  const mountedRef = useMountedRef()
  const unreachable = problem === 'unreachable'
  const Icon = unreachable ? ServerOff : Download
  return (
    <div role="status" className="flex items-center gap-1.5 px-3 pt-1 pb-2.5 text-2xs">
      <Icon className="size-3 shrink-0 text-status-warning" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-foreground">
        {noWrapHost(
          unreachable
            ? t('bots.page.serverDownTitle', 'Can’t reach {{host}}', { host: HOST_MARK })
            : t('resourceManager.serverNeedsUpdateTitle', '{{host}} needs an update', {
                host: HOST_MARK
              }),
          hostLabel
        )}
      </span>
      <Button
        size="xs-compact"
        variant="outline"
        disabled={connecting}
        onClick={() => {
          if (!unreachable) {
            leave()
            appStoreActions.openSettingsPage()
            appStoreActions.openSettingsTarget({
              pane: 'servers',
              repoId: null,
              sectionId: environmentId
            })
            return
          }
          setConnecting(true)
          void connectRuntimeHostAndReloadProjects(environmentId)
            .then((reachable) => {
              // The poll reads it again within its interval instead of replaying the old failure.
              if (reachable) {
                clearRecentRuntimeCompatibilityFailure(environmentId)
              }
            })
            .finally(() => {
              if (mountedRef.current) {
                setConnecting(false)
              }
            })
        }}
      >
        {unreachable
          ? t('bots.page.serverReconnect', 'Reconnect')
          : t('auto.components.automations.hostStatus.action.updateServer', 'Update server')}
      </Button>
    </div>
  )
}
