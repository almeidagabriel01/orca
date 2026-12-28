import { ChevronDown, Cloud, Laptop } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { useHostStructuredAgent } from '@/runtime/native-chat/agent-catalogs/use-host-structured-agent'
import {
  cloudChatAgentFor,
  cloudChatProvider,
  isCloudChatAgent,
  launchSettingsAgent
} from '#shared/agent-launch/cloud/cloud-chat-agent'
import { NativeChatCloudWorkersItem } from './NativeChatCloudWorkersItem'
import type { NativeChatHarnessSwitchControl } from '../structured/use-native-chat-harness-switch'
import { useNativeChatPickerFocusReturn } from '@/components/native-chat/composer/focus/native-chat-picker-focus-return'
import { useNativeChatCloudStart } from './use-native-chat-cloud-start'
import { useNativeChatCloudWorkers } from './use-native-chat-cloud-workers'

const LOCAL_TARGET = { kind: 'local' } as const

/** Where the next message runs: with the local agent, or in its vendor's cloud. Each side is its own
 *  agent of the chat, so a pick is an agent switch and the conversation goes along. */
export function NativeChatRunLocationPicker({
  harnessSwitch,
  focusComposer
}: {
  harnessSwitch: NativeChatHarnessSwitchControl
  focusComposer?: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const { triggerRef, notePick, onInteractOutside, onCloseAutoFocus } =
    useNativeChatPickerFocusReturn(focusComposer)
  const { selectedAgent } = harnessSwitch
  const inCloud = isCloudChatAgent(selectedAgent)
  const localAgent = launchSettingsAgent(selectedAgent)
  const cloudAgent = cloudChatAgentFor(localAgent)
  const offered = useHostStructuredAgent(harnessSwitch.target ?? LOCAL_TARGET, cloudAgent ?? '')
  const cloudStart = useNativeChatCloudStart({
    target: harnessSwitch.target ?? LOCAL_TARGET,
    sessionId: harnessSwitch.sessionId,
    worktreeId: harnessSwitch.worktreeId,
    inCloud
  })
  const hidden =
    !cloudAgent || harnessSwitch.unavailable || (!inCloud && (!offered || harnessSwitch.localOnly))
  const cloudWorkers = useNativeChatCloudWorkers(
    harnessSwitch.target ?? LOCAL_TARGET,
    hidden || inCloud ? undefined : harnessSwitch.sessionId
  )
  if (!cloudAgent || hidden) {
    return null
  }
  const title = t('components.native-chat.runLocation.title', 'Where this chat runs')
  const local = t('components.native-chat.runLocation.local', 'Local')
  const cloud = t('components.native-chat.runLocation.cloud', 'Cloud')
  const withCloudWorkers = cloudWorkers.on === true
  const current = inCloud
    ? cloud
    : withCloudWorkers
      ? t('components.native-chat.runLocation.localWithCloudWorkers', 'Local + cloud')
      : local
  const hint = withCloudWorkers
    ? t(
        'components.native-chat.runLocation.cloudWorkersOnHint',
        'Where this chat runs. Cloud workers are on.'
      )
    : title
  const Icon = inCloud ? Cloud : Laptop
  const choices = [
    {
      agent: localAgent,
      icon: Laptop,
      label: local,
      description: t(
        'components.native-chat.runLocation.localDescription',
        'Works on the files in this workspace'
      )
    },
    {
      agent: cloudAgent,
      icon: Cloud,
      label: cloud,
      description: cloudChatProvider(cloudAgent).returnsChanges
        ? t(
            'components.native-chat.runLocation.cloudPushesDescription',
            "Runs in {{agent}}'s cloud on a copy of your GitHub repo. It can push a branch and open a pull request without asking.",
            { agent: structuredAgentLabel(localAgent) }
          )
        : t(
            'components.native-chat.runLocation.cloudChangesStayDescription',
            "Runs in {{agent}}'s cloud on a copy of your GitHub repo. File changes it makes stay there.",
            { agent: structuredAgentLabel(localAgent) }
          )
    }
  ]
  const move = async (agent: string): Promise<void> => {
    if (isCloudChatAgent(agent) && !(await cloudStart.confirmMove())) {
      return
    }
    if (!(await harnessSwitch.switchTo(agent))) {
      toast.error(
        t(
          'components.native-chat.runLocation.moveFailed',
          "Couldn't change where this chat runs. Try again."
        )
      )
    }
  }
  // A server's setting that failed to read is asked again, so the switch is not left disabled.
  return (
    <DropdownMenu
      onOpenChange={(open) => open && cloudWorkers.on === undefined && cloudWorkers.retry()}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              ref={triggerRef}
              type="button"
              variant="ghost"
              size="xs"
              aria-label={t(
                'components.native-chat.composer.pillAccessibleName',
                '{{value0}} {{value1}}',
                { value0: hint, value1: current }
              )}
              className="min-w-0 shrink"
            >
              <Icon className="size-3.5 shrink-0" aria-hidden />
              <span data-composer-label className="truncate">
                {current}
              </span>
              <ChevronDown className="size-3" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4} collisionPadding={8}>
          {hint}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="start"
        side="top"
        collisionPadding={8}
        className="w-72 max-w-(--radix-dropdown-menu-content-available-width)"
        onInteractOutside={onInteractOutside}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DropdownMenuRadioGroup aria-label={title} value={selectedAgent}>
          {choices.map((choice) => (
            <DropdownMenuRadioItem
              key={choice.agent}
              value={choice.agent}
              onSelect={() => {
                notePick()
                if (choice.agent !== selectedAgent) {
                  void move(choice.agent)
                }
              }}
            >
              <div className="min-w-0 py-0.5">
                <span className="flex min-w-0 items-center gap-1.5">
                  <choice.icon className="size-3.5 shrink-0" aria-hidden />
                  <span>{choice.label}</span>
                </span>
                <div className="text-xs font-normal text-muted-foreground">
                  {choice.description}
                </div>
              </div>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {harnessSwitch.sessionId && cloudWorkers.supported ? (
          <NativeChatCloudWorkersItem
            target={harnessSwitch.target ?? LOCAL_TARGET}
            sessionId={harnessSwitch.sessionId}
            agentLabel={structuredAgentLabel(localAgent)}
            on={cloudWorkers.on}
          />
        ) : null}
      </DropdownMenuContent>
      {cloudStart.dialogs}
    </DropdownMenu>
  )
}
