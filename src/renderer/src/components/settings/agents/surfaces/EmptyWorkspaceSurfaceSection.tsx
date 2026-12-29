import type { JSX } from 'react'
import {
  Ban,
  Bot,
  Check,
  ChevronDown,
  FilePlus,
  Globe,
  Smartphone,
  TerminalSquare,
  type LucideIcon
} from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { newAgentLaunchesMayOpenChats } from '@/runtime/native-chat/local-sessions/local-structured-chats'
import { Button } from '../../../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '../../../ui/dropdown-menu'
import type { GlobalSettings } from '#shared/settings/global-settings-types'
import {
  emptyWorkspaceSurfaceOpensAgent,
  normalizeEmptyWorkspaceAgentSurface,
  normalizeEmptyWorkspaceSurface,
  type EmptyWorkspaceAgentSurface,
  type EmptyWorkspaceMenuSurface,
  type EmptyWorkspaceSurface
} from '#shared/agent-launch/choices/empty-workspace-surface'
import { nativeChatPreferenceFor } from '#shared/agent-launch/choices/structured-native-chat-launch-route'
import { SettingsRow, SettingsSegmentedControl } from '../../form-controls/SettingsFormControls'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { EMPTY_WORKSPACE_SURFACE_SECTION_ID } from './empty-workspace-surface-search'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { readHostOwnedSetting } from '#shared/settings/host-owned-settings'
import type { SettingsHostScope } from '@/runtime/hosts/selection/settings-host-scope'
import {
  getHostSettingUnsupportedNote,
  getHostSettingUpdateFailedMessage,
  useServerSettingValue,
  useSettingsHostLabel
} from '../../host-scope/use-host-setting'
import type { HostSettingsReply } from '#shared/rpc-contract/client-ui/client-settings-rpc-results'
import { rememberHostEmptyWorkspaceSettings } from '@/lib/workspace/activation/initial-surface/host-empty-workspace-settings'

const MENU_ICONS: Record<EmptyWorkspaceMenuSurface, LucideIcon> = {
  'new-terminal': TerminalSquare,
  'new-browser': Globe,
  'new-markdown': FilePlus,
  'new-simulator': Smartphone
}

type SectionProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}

type HostChoice = Pick<
  GlobalSettings,
  'emptyWorkspaceSurface' | 'emptyWorkspaceAgentSurface' | 'agentDefaultSurface'
>

/** The host's own choice; undefined for an older host that has none. */
function readHostChoice(settings: HostSettingsReply): HostChoice | undefined {
  const surface = readHostOwnedSetting(settings, 'emptyWorkspaceSurface')
  if (surface === undefined) {
    return undefined
  }
  return {
    emptyWorkspaceSurface: surface,
    // A host reports a default how even with no agent chosen; then Open agents as decides.
    ...(emptyWorkspaceSurfaceOpensAgent(surface)
      ? { emptyWorkspaceAgentSurface: readHostOwnedSetting(settings, 'emptyWorkspaceAgentSurface') }
      : {}),
    agentDefaultSurface: readHostOwnedSetting(settings, 'agentDefaultSurface')
  }
}

/**
 * What clicking a workspace with no tabs opens: any + menu item, the default agent, or nothing.
 * Per host, like Open agents as: the picked host's workspaces follow its own choice.
 */
export function EmptyWorkspaceSurfaceSection({
  hostScope,
  ...props
}: SectionProps & { hostScope: SettingsHostScope }): JSX.Element {
  const t = useTranslate()
  const host = useSettingsHostLabel(hostScope.target)
  const environmentId =
    hostScope.target.kind === 'environment' ? hostScope.target.environmentId : null
  const remote = useServerSettingValue({
    environmentId,
    read: readHostChoice,
    updateFailedMessage: getHostSettingUpdateFailedMessage(host, t)
  })
  const simulatorAvailable =
    navigator.userAgent.includes('Mac') && props.settings.mobileEmulatorEnabled !== false
  if (!environmentId) {
    return <EmptyWorkspaceSurfaceView {...props} simulatorAvailable={simulatorAvailable} />
  }
  if (remote.setting.state !== 'ready') {
    return (
      <div id={EMPTY_WORKSPACE_SURFACE_SECTION_ID} className="scroll-mt-8">
        <SettingsGroup>
          <SettingsRow
            label={t('settings.agents.emptyWorkspace.title', 'Opening a workspace with no tabs')}
            description={
              remote.setting.state === 'unsupported' ? getHostSettingUnsupportedNote(host, t) : null
            }
            control={remote.setting.state === 'loading' ? <LoadingSpinner /> : null}
          />
        </SettingsGroup>
      </div>
    )
  }
  const choice = remote.setting.value
  const write = (updates: Partial<GlobalSettings>): void => {
    const next = { ...choice, ...updates }
    rememberHostEmptyWorkspaceSettings(environmentId, next)
    void remote.update(updates, next)
  }
  return (
    <EmptyWorkspaceSurfaceView
      // Only the host's own values decide; this computer's per-agent choices do not apply there.
      settings={{ ...props.settings, nativeChatProviders: undefined, ...choice }}
      updateSettings={write}
      simulatorAvailable={simulatorAvailable}
    />
  )
}

export function EmptyWorkspaceSurfaceView({
  settings,
  updateSettings,
  simulatorAvailable
}: SectionProps & {
  simulatorAvailable: boolean
}): JSX.Element {
  const t = useTranslate()
  // The + menu's own items and names.
  const options: { value: EmptyWorkspaceMenuSurface; label: string }[] = [
    {
      value: 'new-terminal',
      label: t('auto.components.tab.bar.TabBar.d364f3c8d4', 'New Terminal')
    },
    {
      value: 'new-browser',
      label: t('auto.components.tab.bar.TabBar.4833fb2cbe', 'New Browser Tab')
    },
    { value: 'new-markdown', label: t('auto.components.tab.bar.TabBar.3d5d6c960d', 'New Markdown') }
  ]
  if (simulatorAvailable) {
    options.push({
      value: 'new-simulator',
      label: t('auto.components.tab.bar.TabBar.fd2b42aaa3', 'New Mobile Emulator')
    })
  }
  const saved = settings.defaultTuiAgent === 'blank' ? null : settings.defaultTuiAgent
  // Unset follows the original rule, so show what it does today. An older `agent:<id>` reads as
  // the default agent: the project's default, else the global one, picks which agent opens.
  const stored = normalizeEmptyWorkspaceSurface(settings.emptyWorkspaceSurface)
  const value: EmptyWorkspaceSurface = emptyWorkspaceSurfaceOpensAgent(stored)
    ? 'default-agent'
    : (stored ??
      (saved && newAgentLaunchesMayOpenChats(settings) ? 'default-agent' : 'new-terminal'))
  const opensAgent = value === 'default-agent'
  // Unset follows Open agents as for the default agent, so show what that opens today.
  const agentSurface: EmptyWorkspaceAgentSurface =
    normalizeEmptyWorkspaceAgentSurface(settings.emptyWorkspaceAgentSurface) ??
    (nativeChatPreferenceFor(settings, saved ?? '') ? 'chat' : 'terminal')
  const pick = (surface: EmptyWorkspaceSurface): void => {
    // Saved with how the agent opens, so the choice stays as shown.
    updateSettings(
      surface === 'default-agent'
        ? { emptyWorkspaceSurface: surface, emptyWorkspaceAgentSurface: agentSurface }
        : { emptyWorkspaceSurface: surface }
    )
  }
  const menuItems = options.map((option) => ({
    id: option.value,
    label: option.label,
    icon: MENU_ICONS[option.value],
    run: () => pick(option.value)
  }))
  const title = t('settings.agents.emptyWorkspace.title', 'Opening a workspace with no tabs')
  const nothing = t('settings.agents.emptyWorkspace.nothing', 'Nothing')
  const defaultAgent = t('settings.agents.emptyWorkspace.defaultAgent', 'Default agent')
  const current =
    value === 'nothing'
      ? { icon: <Ban className="size-4" />, label: nothing }
      : opensAgent
        ? { icon: <Bot className="size-4" />, label: defaultAgent }
        : (() => {
            const item = menuItems.find((entry) => entry.id === value)
            const Icon = item?.icon ?? TerminalSquare
            return { icon: <Icon className="size-4" />, label: item?.label ?? value }
          })()
  return (
    <div id={EMPTY_WORKSPACE_SURFACE_SECTION_ID} className="scroll-mt-8">
      <SettingsGroup>
        <SettingsRow
          label={title}
          description={t(
            'settings.agents.emptyWorkspace.descriptionDefaultAgent',
            "Any item of the + menu, the project's default agent (else the global one), or nothing."
          )}
          control={
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={title}
                  className="w-56 justify-between"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {current.icon}
                    <span className="truncate">{current.label}</span>
                  </span>
                  <ChevronDown className="size-4 opacity-50" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                sideOffset={6}
                collisionPadding={8}
                className="w-72 max-w-[calc(100vw-1rem)]"
              >
                {/* Named rows, not an icon strip: every choice says what it opens. */}
                {menuItems.map((item) => (
                  <DropdownMenuItem key={item.id} variant="launch" onSelect={item.run}>
                    <item.icon className="size-3.5" />
                    <span className="flex-1">{item.label}</span>
                    {value === item.id ? <Check className="size-3.5" aria-hidden="true" /> : null}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="launch" onSelect={() => pick('default-agent')}>
                  <Bot className="size-3.5" />
                  <span className="flex-1">{defaultAgent}</span>
                  {opensAgent ? <Check className="size-3.5" aria-hidden="true" /> : null}
                </DropdownMenuItem>
                <DropdownMenuItem variant="launch" onSelect={() => pick('nothing')}>
                  <Ban className="size-3.5" />
                  <span className="flex-1">{nothing}</span>
                  {value === 'nothing' ? <Check className="size-3.5" aria-hidden="true" /> : null}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          }
        />
        {opensAgent ? (
          <SettingsRow
            label={t('settings.agents.emptyWorkspace.openAs', 'Open as')}
            description={t(
              'settings.agents.emptyWorkspace.openAsDescription',
              'Chat opens the chat UI; Terminal opens the agent in a terminal.'
            )}
            control={
              <SettingsSegmentedControl
                size="sm"
                ariaLabel={t('settings.agents.emptyWorkspace.openAs', 'Open as')}
                value={agentSurface}
                onChange={(surface) =>
                  updateSettings({
                    emptyWorkspaceSurface: value,
                    emptyWorkspaceAgentSurface: surface
                  })
                }
                options={[
                  { value: 'chat', label: t('settings.agents.emptyWorkspace.openAsChat', 'Chat') },
                  {
                    value: 'terminal',
                    label: t('settings.agents.emptyWorkspace.openAsTerminal', 'Terminal')
                  }
                ]}
              />
            }
          />
        ) : null}
      </SettingsGroup>
    </div>
  )
}
