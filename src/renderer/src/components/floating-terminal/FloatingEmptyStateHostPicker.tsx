import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { HostRowIcon } from '@/components/host-picker/host-row-icon'
import { useTranslate } from '@/i18n/use-translate'
import { chooseFloatingWorkspaceHost } from '@/store/workspaces/floating/floating-workspace-host'
import {
  useFloatingWorkspaceHost,
  useFloatingWorkspaceHostChoices
} from '@/store/workspaces/floating/use-floating-workspace-host'
import { FloatingWorkspaceHostRows } from './FloatingWorkspaceHostRows'

/** The empty panel's computer choice, the same one the "+" menu shows; absent with no paired server. */
export function FloatingEmptyStateHostPicker(): React.JSX.Element | null {
  const t = useTranslate()
  const hosts = useFloatingWorkspaceHostChoices()
  const hostId = useFloatingWorkspaceHost()
  if (hosts.length === 0) {
    return null
  }
  const heading = t('floatingWorkspace.host.heading', 'Open terminals and agents on')
  const label = hosts.find((host) => host.id === hostId)?.label ?? hostId
  return (
    <div className="mb-1.5 flex w-full min-w-0 items-center justify-between gap-2 px-3 text-xs text-muted-foreground">
      <span className="shrink-0">{heading}</span>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="min-w-0 shrink"
            aria-label={`${heading} ${label}`}
          >
            <HostRowIcon hostId={hostId} className="size-3 shrink-0" />
            <span className="truncate text-foreground">{label}</span>
            <ChevronDown className="size-3 shrink-0" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <FloatingWorkspaceHostRows
            hosts={hosts}
            value={hostId}
            onPick={chooseFloatingWorkspaceHost}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
