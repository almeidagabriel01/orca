import { createContext, useContext } from 'react'
import { ChevronDown, Server } from 'lucide-react'
import { FloatingWorkspaceHostRows } from '@/components/floating-terminal/FloatingWorkspaceHostRows'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import {
  openFloatingChatOnHost,
  type FloatingChatSource
} from '@/lib/agent-session/launch/open-floating-chat-on-host'
import { useFloatingWorkspaceHostChoices } from '@/store/workspaces/floating/use-floating-workspace-host'
import type { ExecutionHostId } from '#shared/execution-host/execution-host'

/** The floating chat around this composer; null everywhere else. */
export const FloatingChatSourceContext = createContext<FloatingChatSource | null>(null)

/** The footer's machine name as a choice of computer, or as plain text with no paired server. */
export function FloatingChatHostPicker({
  hostId,
  children
}: {
  hostId: ExecutionHostId
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const source = useContext(FloatingChatSourceContext)
  const hosts = useFloatingWorkspaceHostChoices()
  if (!source || hosts.length === 0) {
    return (
      <span className="hidden min-w-0 max-w-40 shrink items-center gap-1 @sm:flex">
        <Server className="size-3 shrink-0" aria-hidden />
        {children}
      </span>
    )
  }
  const heading = source.empty
    ? t('floatingWorkspace.host.runChatOn', 'Run this chat on')
    : t('floatingWorkspace.host.newChatOn', 'Start a new chat on')
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="hidden h-5.5 min-w-0 max-w-44 shrink justify-start @sm:flex"
          aria-label={heading}
        >
          <Server className="size-3 shrink-0" aria-hidden />
          {children}
          <ChevronDown className="size-3 shrink-0" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" sideOffset={6} className="w-72">
        <DropdownMenuLabel>{heading}</DropdownMenuLabel>
        <FloatingWorkspaceHostRows
          hosts={hosts}
          value={hostId}
          onPick={(picked) => void openFloatingChatOnHost(source, picked)}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
