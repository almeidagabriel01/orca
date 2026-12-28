import { useEffect, useState } from 'react'
import { TerminalSquare } from 'lucide-react'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { chooseFloatingWorkspaceHost } from '@/store/workspaces/floating/floating-workspace-host'
import {
  useFloatingWorkspaceHost,
  useFloatingWorkspaceHostChoices
} from '@/store/workspaces/floating/use-floating-workspace-host'
import { FloatingWorkspaceHostRows } from './FloatingWorkspaceHostRows'
import { canOpenHostTerminal } from './workspace/floating-workspace-host-terminal'
import { parseExecutionHostId, type ExecutionHostId } from '#shared/execution-host/execution-host'
import type { RuntimeTerminalSummaryWithoutPreview } from '#shared/terminal/runtime/runtime-terminal-contracts'
import { FLOATING_TERMINAL_WORKTREE_ID } from '#shared/workspace/identity/floating-workspace-id'

/** The terminals running in a server's own floating workspace that this window does not show yet. */
function useHostFloatingTerminals(
  environmentId: string | null
): RuntimeTerminalSummaryWithoutPreview[] {
  const [listing, setListing] = useState<{
    environmentId: string
    terminals: RuntimeTerminalSummaryWithoutPreview[]
  } | null>(null)
  const terminals = listing && listing.environmentId === environmentId ? listing.terminals : []
  useEffect(() => {
    if (!environmentId) {
      return
    }
    let current = true
    void callRuntimeRpc(
      { kind: 'environment', environmentId },
      'terminal.list',
      {
        worktree: toRuntimeWorktreeSelector(FLOATING_TERMINAL_WORKTREE_ID),
        includeVisualLayouts: false,
        includePreview: false
      },
      { timeoutMs: 15_000 }
    )
      .then((result) => {
        if (current) {
          setListing({
            environmentId,
            terminals: result.terminals.filter((terminal) => terminal.connected)
          })
        }
      })
      // The rows that start something new do not depend on this listing.
      .catch(() => {})
    return () => {
      current = false
    }
  }, [environmentId])
  const openable = useAppStoreFields(
    ['tabsByWorktree', 'closedTerminalTabTombstonesByTabId'],
    (state) =>
      terminals
        .filter((terminal) => canOpenHostTerminal(state, terminal))
        .map((terminal) => terminal.handle)
        .join('\n')
  )
  const handles = new Set(openable.split('\n'))
  return terminals.filter((terminal) => handles.has(terminal.handle))
}

/** Opens the floating "+" menu: which computer its terminals and agents start on. */
export function FloatingWorkspaceHostChoice(): React.JSX.Element | null {
  const t = useTranslate()
  const hosts = useFloatingWorkspaceHostChoices()
  const hostId = useFloatingWorkspaceHost()
  if (hosts.length === 0) {
    return null
  }
  return (
    <>
      <DropdownMenuLabel>
        {t('floatingWorkspace.host.heading', 'Open terminals and agents on')}
      </DropdownMenuLabel>
      <FloatingWorkspaceHostRows
        hosts={hosts}
        value={hostId}
        onPick={chooseFloatingWorkspaceHost}
        keepMenuOpen
      />
      <DropdownMenuSeparator />
    </>
  )
}

/** Closes the floating "+" menu: what already runs in the chosen server's own floating workspace. */
export function FloatingWorkspaceRunningTerminals({
  onOpen
}: {
  onOpen: (hostId: ExecutionHostId, terminal: RuntimeTerminalSummaryWithoutPreview) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const hostId = useFloatingWorkspaceHost()
  const host = parseExecutionHostId(hostId)
  const running = useHostFloatingTerminals(host?.kind === 'runtime' ? host.environmentId : null)
  if (running.length === 0) {
    return null
  }
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>
        {t(
          'auto.components.floating.terminal.FloatingWorkspaceHostMenu.running',
          'Running on this server'
        )}
      </DropdownMenuLabel>
      {running.map((terminal) => (
        <DropdownMenuItem key={terminal.handle} onSelect={() => onOpen(hostId, terminal)}>
          <TerminalSquare />
          <span className="min-w-0 flex-1 truncate">
            {terminal.paneTitle || terminal.title || t('tabHoverCard.terminal', 'Terminal')}
          </span>
        </DropdownMenuItem>
      ))}
    </>
  )
}
