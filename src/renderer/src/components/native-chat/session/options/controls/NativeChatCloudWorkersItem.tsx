import { toast } from 'sonner'
import { DropdownMenuCheckboxItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'

/** The switch for this chat's cloud workers; `on` is undefined until it is known. */
export function NativeChatCloudWorkersItem({
  target,
  sessionId,
  agentLabel,
  on
}: {
  target: RuntimeClientTarget
  sessionId: string
  agentLabel: string
  on: boolean | undefined
}): React.JSX.Element {
  const t = useTranslate()
  const failed = t(
    'components.native-chat.cloudWorkers.updateFailed',
    "Couldn't change cloud workers for this chat. Try again."
  )
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuCheckboxItem
        checked={on === true}
        disabled={on === undefined}
        onSelect={(event) => event.preventDefault()}
        onCheckedChange={(checked) => {
          callStructuredAgentSession(target, 'agentSession.setCloudWorkers', {
            sessionId,
            value: checked === true ? 'on' : 'off'
          }).catch(() => toast.error(failed))
        }}
      >
        <div className="min-w-0 py-0.5">
          <span>{t('components.native-chat.cloudWorkers.title', 'Cloud workers')}</span>
          <div className="text-xs font-normal text-muted-foreground">
            {t(
              'components.native-chat.cloudWorkers.description',
              "This agent can send long or heavy tasks to {{agent}}'s cloud and keep working here.",
              { agent: agentLabel }
            )}
          </div>
        </div>
      </DropdownMenuCheckboxItem>
    </>
  )
}
