import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuShortcut
} from '@/components/ui/dropdown-menu'
import { HostRowIcon } from '@/components/host-picker/host-row-icon'
import { useTranslate } from '@/i18n/use-translate'
import { getExecutionHostHealthLabel } from '@/runtime/hosts/display/runtime-host-copy'
import type { ExecutionHostId } from '#shared/execution-host/execution-host'
import type { ExecutionHostRegistryEntry } from '#shared/execution-host/execution-host-registry-entry'

/** One row per host, the current one checked; a server that can't be reached now says why. */
export function FloatingWorkspaceHostRows({
  hosts,
  value,
  onPick,
  keepMenuOpen = false
}: {
  hosts: readonly ExecutionHostRegistryEntry[]
  value: ExecutionHostId
  onPick: (hostId: ExecutionHostId) => void
  keepMenuOpen?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <DropdownMenuRadioGroup value={value}>
      {hosts.map((host) => {
        const available = host.kind === 'local' || host.health === 'available'
        return (
          <DropdownMenuRadioItem
            key={host.id}
            value={host.id}
            indicator="check"
            disabled={!available}
            onSelect={(event) => {
              if (keepMenuOpen) {
                event.preventDefault()
              }
              if (host.id !== value) {
                onPick(host.id)
              }
            }}
          >
            <HostRowIcon hostId={host.id} />
            <span className="min-w-0 flex-1 truncate" title={host.label}>
              {host.label}
            </span>
            {available ? null : (
              <DropdownMenuShortcut>
                {getExecutionHostHealthLabel(host.health, host.blockedReason, t, host.vmState)}
              </DropdownMenuShortcut>
            )}
          </DropdownMenuRadioItem>
        )
      })}
    </DropdownMenuRadioGroup>
  )
}
