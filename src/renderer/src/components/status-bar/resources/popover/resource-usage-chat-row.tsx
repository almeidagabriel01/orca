import React, { useCallback, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { isTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import type { ChatAgentMemory } from '../../../../../../shared/diagnostics/process-stats-types'
import { resourceChatName } from './resource-chat-name'
import { MetricPair, RESOURCE_ROW_CLS, ResourceRowLead } from './resource-usage-metrics'
import { isResourceSessionActivationKey } from '../session-actions/resource-session-navigation'
import { parseExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { ProcessTreeToggle, SessionProcessTreeView } from './resource-usage-session-processes'

/** A workspace's chat rows; samples share each workspace's chat array, so unrelated updates skip them. */
export const ChatRows = React.memo(function ChatRows({
  chats,
  worktreeId,
  runtimeHostId,
  unplaced,
  level,
  workspacePath,
  onOpenChat
}: {
  chats: readonly ChatAgentMemory[]
  level: number
  worktreeId: string
  runtimeHostId?: string
  workspacePath: string | null
  /** This window can't reach the workspace, so its chats are read-only. */
  unplaced?: true
  onOpenChat: (worktreeId: string, agentSessionId: string, runtimeHostId?: string) => void
}): React.JSX.Element {
  // Stable, so a chat whose values didn't change skips its render when another chat's do.
  const openChat = useCallback(
    (agentSessionId: string): void => onOpenChat(worktreeId, agentSessionId, runtimeHostId),
    [onOpenChat, worktreeId, runtimeHostId]
  )
  const open = unplaced ? undefined : openChat
  const host = parseExecutionHostId(runtimeHostId)
  const environmentId = host?.kind === 'runtime' ? host.environmentId : undefined
  return (
    <>
      {chats.map((chat) => (
        <ChatRow
          key={chat.agentSessionId}
          chat={chat}
          level={level}
          onOpen={open}
          environmentId={environmentId}
          workspacePath={workspacePath}
        />
      ))}
    </>
  )
})

/** A chat agent and the processes running under it; it stops from the chat, so the row has no kill action. */
const ChatRow = React.memo(function ChatRow({
  chat,
  level,
  onOpen,
  environmentId,
  workspacePath
}: {
  chat: ChatAgentMemory
  level: number
  /** Absent when this window can't reach the chat's workspace, so the row is read-only. */
  onOpen?: (agentSessionId: string) => void
  /** The paired server that runs the chat, which answers for its processes. */
  environmentId?: string
  workspacePath: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const [expanded, setExpanded] = useState(false)
  const agent = isTuiAgent(chat.agent) ? chat.agent : null
  const open = onOpen ? (): void => onOpen(chat.agentSessionId) : undefined
  const name = resourceChatName(chat)
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <div
            className={cn(RESOURCE_ROW_CLS, open && 'cursor-pointer')}
            onClick={open}
            role={open ? 'button' : undefined}
            tabIndex={0}
            onKeyDown={
              open
                ? (e) => {
                    if (isResourceSessionActivationKey(e.key)) {
                      e.preventDefault()
                      open()
                    }
                  }
                : undefined
            }
          >
            <ResourceRowLead level={level} icon={<AgentIcon agent={agent} size={12} />}>
              <ProcessTreeToggle expanded={expanded} onToggle={() => setExpanded((v) => !v)} />
              <span className="min-w-0 flex-1 truncate">{name}</span>
            </ResourceRowLead>
            <MetricPair cpu={chat.cpu} memory={chat.memory} secondary flagHeavy />
          </div>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4} className="z-[70] max-w-[320px]">
          {/* Why: truncated chat names need their full text; the second line says what the numbers cover. */}
          <div className="break-words font-medium">{name}</div>
          <div>
            {t(
              'resourceManager.chatRow.tooltip',
              '{{agent}} chat, including the processes running under it',
              { agent: structuredAgentLabel(chat.agent) }
            )}
          </div>
        </TooltipContent>
      </Tooltip>
      {expanded ? (
        <SessionProcessTreeView
          sessionId={chat.agentSessionId}
          environmentId={environmentId}
          workspacePath={workspacePath}
          level={level}
        />
      ) : null}
    </>
  )
})

/** Agent processes no single chat owns, such as a server several chats share. */
export function SharedAgentProcessesRow({
  usage
}: {
  usage: { cpu: number; memory: number }
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className={RESOURCE_ROW_CLS}>
      <ResourceRowLead level={0}>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {t('resourceManager.sharedAgentProcesses', 'Shared agent processes')}
        </span>
      </ResourceRowLead>
      <MetricPair cpu={usage.cpu} memory={usage.memory} />
    </div>
  )
}

/** Embedded browser renderer processes separated from Orca's own app renderer. */
export function BrowserProcessesRow({
  usage
}: {
  usage: { cpu: number; memory: number }
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className={RESOURCE_ROW_CLS}>
      <ResourceRowLead level={0}>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {t('resourceManager.browserProcesses', 'Browser tabs')}
        </span>
      </ResourceRowLead>
      <MetricPair cpu={usage.cpu} memory={usage.memory} />
    </div>
  )
}
