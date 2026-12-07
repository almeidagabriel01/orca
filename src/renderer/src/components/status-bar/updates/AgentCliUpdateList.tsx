import { Copy, ExternalLink, Loader2, Monitor, Server } from 'lucide-react'
import { toast } from 'sonner'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store/index'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { agentCliProductName } from '@/components/agent-cli-update/agent-cli-product-name'
import { openAgentCliUpdateFailure } from '@/components/agent-cli-update/agent-cli-update-failure-modal'
import { agentCliUpdateHostTarget } from '@/store/slices/runtime-host-updates/agent-cli-updates'
import type { AgentCliHostStatus } from '@/store/slices/runtime-host-updates/agent-cli-host-status'
import { agentCliManualUpdate } from '../../../../../shared/agent-launch/installation/agent-cli-update'
import {
  agentCliUpdateHostRows,
  agentCliUpdateStartable,
  type AgentCliUpdateHost,
  type AgentCliUpdateHostRow
} from '../../../../../shared/agent-launch/installation/agent-cli-update-runs'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'

export type AgentCliUpdateRow = AgentCliUpdateHostRow & { hostKey: string }

/** Every update offered or run on a host, including one started from a chat's notice. */
export function agentCliUpdateRows(hostKey: string, host: AgentCliUpdateHost): AgentCliUpdateRow[] {
  return agentCliUpdateHostRows(host).map((row) => ({ hostKey, ...row }))
}

export type AgentCliUpdateGroup = {
  hostKey: string
  /** Null when every row is on this computer and no other host is added, so no host heading is needed. */
  label: string | null
  rows: readonly AgentCliUpdateRow[]
  updated?: AgentCliUpdateHost['updated']
  status?: AgentCliHostStatus['state']
}

export function runAgentCliUpdateRow(row: AgentCliUpdateRow): void {
  void useAppStore.getState().runAgentCliUpdate(agentCliUpdateHostTarget(row.hostKey), row.agent)
}

/** For a CLI Orca can't update itself: the user runs its command in a terminal. Resolves whether it copied. */
export function copyAgentCliUpdateCommand(
  command: string,
  t: Translate,
  // Off when the button itself shows that it copied.
  { announce = true }: { announce?: boolean } = {}
): Promise<boolean> {
  return window.api.ui.writeClipboardText(command).then(
    () => {
      if (announce) {
        toast.success(t('agentCliUpdate.commandCopied', 'Command copied'))
      }
      return true
    },
    () => {
      toast.error(t('agentCliUpdate.commandNotCopied', 'Could not copy the command'))
      return false
    }
  )
}

function AgentCliUpdateListRow({
  row,
  hostLabel,
  onUpdate,
  hostOnly = false,
  hideUpdate = false
}: {
  row: AgentCliUpdateRow
  /** The computer heading this row sits under, when the list names computers. */
  hostLabel: string | null
  onUpdate: (row: AgentCliUpdateRow) => void
  hostOnly?: boolean
  hideUpdate?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const { update, run } = row
  const manual = update ? agentCliManualUpdate(update) : null
  const product = agentCliProductName(row.agent, t, 'short')
  // Repeated Update, Try again and Copy buttons name the CLI and computer they act on, after the
  // visible label so speech and voice control match what is shown.
  const target = hostLabel
    ? t('agentCliUpdate.cliOnHost', '{{cli}} on {{host}}', { cli: product, host: hostLabel })
    : product
  const named = (label: string): string =>
    t('statusBar.attention.actionFor', '{{action}}, {{name}}', { action: label, name: target })
  const tryAgain = t('agentCliUpdate.tryAgain', 'Try again')
  const updateLabel = t('agentCliUpdate.update', 'Update')
  const copyLabel = t('agentCliUpdate.copyCommand', 'Copy')
  const openLabel = t('agentCliUpdate.open', 'Open')
  const openInstructions = t('agentCliUpdate.openInstructions', 'Open update instructions')
  const failed = t('agentCliUpdate.failedStatus', 'Failed')
  return (
    <div>
      <div
        className={`flex items-center gap-2 rounded-md pe-1 ${hostOnly ? 'h-7 ps-7' : 'h-9 ps-2'}`}
      >
        {hostOnly ? (
          <>
            {row.hostKey === '' ? (
              <Monitor className="size-3 shrink-0 text-muted-foreground" />
            ) : (
              <Server className="size-3 shrink-0 text-muted-foreground" />
            )}
            <span
              className="min-w-0 truncate text-2xs text-muted-foreground"
              title={hostLabel ?? undefined}
            >
              {hostLabel ?? t('agentCliUpdate.thisComputer', 'This computer')}
            </span>
          </>
        ) : (
          <>
            <AgentIcon agent={row.agent} size={14} />
            <span className="truncate text-[13px]">{product}</span>
          </>
        )}
        <span className="ms-auto flex shrink-0 items-center gap-1.5">
          {run?.phase === 'queued' ? (
            <span className="text-2xs text-muted-foreground">
              {t('agentCliUpdate.queued', 'Queued')}
            </span>
          ) : run?.phase === 'running' ? (
            <>
              <span className="text-2xs text-muted-foreground">
                {t('agentCliUpdate.updating', 'Updating…')}
              </span>
              <Loader2 className="size-3 animate-spin text-muted-foreground motion-reduce:animate-none" />
            </>
          ) : run?.phase === 'failed' ? (
            <>
              {/* Plain status text like the popover's other rows; it still opens the error. */}
              <button
                type="button"
                aria-label={named(failed)}
                title={t(
                  'agentCliUpdate.failedChipTooltip',
                  'Update failed. Click to see details.'
                )}
                className="cursor-pointer rounded text-2xs text-destructive hover:underline focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
                onClick={() =>
                  openAgentCliUpdateFailure({
                    hostKey: row.hostKey,
                    agent: row.agent,
                    tryAgain: () => onUpdate(row)
                  })
                }
              >
                {failed}
              </button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label={named(tryAgain)}
                data-attention-row-action=""
                onClick={() => onUpdate(row)}
              >
                {tryAgain}
              </Button>
            </>
          ) : (
            <>
              {update ? (
                // Versions always read left to right, so an RTL layout never shows an upgrade backwards.
                <span dir="ltr" className="text-2xs text-muted-foreground tabular-nums">
                  {t('agentCliUpdate.versions', '{{installed}} → {{latest}}', {
                    installed: update.installedVersion,
                    latest: update.latestVersion
                  })}
                </span>
              ) : null}
              {manual && 'url' in manual ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  aria-label={named(openInstructions)}
                  data-attention-row-action=""
                  onClick={(event) => openAppHttpLink(manual.url, { event })}
                >
                  <ExternalLink />
                  {openLabel}
                </Button>
              ) : manual ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  aria-label={named(copyLabel)}
                  data-attention-row-action=""
                  onClick={() => void copyAgentCliUpdateCommand(manual.command, t)}
                >
                  <Copy />
                  {copyLabel}
                </Button>
              ) : !hideUpdate ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  aria-label={named(updateLabel)}
                  data-attention-row-action=""
                  onClick={() => onUpdate(row)}
                >
                  {updateLabel}
                </Button>
              ) : null}
            </>
          )}
        </span>
      </div>
      {manual ? (
        <p className="px-2 pb-1.5 text-2xs text-muted-foreground">
          {'url' in manual ? (
            <>
              {t('agentCliUpdate.updateInstructions', 'Update instructions:')}{' '}
              <span className="break-all">{manual.url}</span>
            </>
          ) : (
            <>
              {t('agentCliUpdate.manualHint', 'Run in a terminal:')}{' '}
              <code className="font-mono break-all text-foreground">{manual.command}</code>
            </>
          )}
        </p>
      ) : null}
    </div>
  )
}

export function agentCliUpdatesByProvider(groups: readonly AgentCliUpdateGroup[]) {
  const agents = [...new Set(groups.flatMap((group) => group.rows.map((row) => row.agent)))]
  return agents.map((agent) => ({
    agent,
    hosts: groups.map((group) => ({
      ...group,
      row: group.rows.find((row) => row.agent === agent) ?? null
    }))
  }))
}

export function agentCliHostCanUpdate(group: Pick<AgentCliUpdateGroup, 'status'>): boolean {
  return group.status !== 'offline' && group.status !== 'unknown' && group.status !== 'checking'
}

/** The status bar popover's body: one entry per CLI with each computer's result. */
export function AgentCliUpdateList({
  groups,
  onUpdate,
  onUpdateAll
}: {
  groups: readonly AgentCliUpdateGroup[]
  onUpdate: (row: AgentCliUpdateRow) => void
  onUpdateAll: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const providers = agentCliUpdatesByProvider(groups)
  const startable = groups
    .filter(agentCliHostCanUpdate)
    .flatMap((group) => group.rows)
    .filter(agentCliUpdateStartable)
  return (
    <div className="flex flex-col p-1">
      <div className="flex min-h-7 items-center gap-2 ps-2 pe-1">
        <span className="text-2xs font-medium text-muted-foreground">
          {t('agentCliUpdate.sectionHeading', 'CLIs')}
        </span>
        {new Set(startable.map((row) => row.agent)).size > 1 ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="ms-auto"
            data-attention-row-action=""
            onClick={onUpdateAll}
          >
            {t('agentCliUpdate.updateAll', 'Update all')}
          </Button>
        ) : null}
      </div>
      {providers.map(({ agent, hosts }) => {
        const available = hosts
          .filter(agentCliHostCanUpdate)
          .flatMap(({ row }) => (row && agentCliUpdateStartable(row) ? [row] : []))
        if (hosts.length === 1 && hosts[0]?.row && agentCliHostCanUpdate(hosts[0])) {
          return (
            <AgentCliUpdateListRow
              key={agent}
              row={hosts[0].row}
              hostLabel={hosts[0].label}
              onUpdate={onUpdate}
            />
          )
        }
        return (
          <div key={agent}>
            <div className="flex min-h-9 items-center gap-2 ps-2 pe-1">
              <AgentIcon agent={agent} size={14} />
              <span className="truncate text-[13px]">{agentCliProductName(agent, t, 'short')}</span>
              {available.length > 1 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="ms-auto"
                  data-attention-row-action=""
                  aria-label={t('statusBar.attention.actionFor', '{{action}}, {{name}}', {
                    action:
                      available.length === 2
                        ? t('agentCliUpdate.updateBoth', 'Update both')
                        : t('agentCliUpdate.updateHosts', 'Update hosts'),
                    name: agentCliProductName(agent, t, 'short')
                  })}
                  onClick={() => available.forEach(onUpdate)}
                >
                  {available.length === 2
                    ? t('agentCliUpdate.updateBoth', 'Update both')
                    : t('agentCliUpdate.updateHosts', 'Update hosts')}
                </Button>
              ) : null}
            </div>
            {hosts.map((host) => {
              const status = host.status
              if (status === 'offline' || status === 'unknown' || status === 'checking') {
                const text =
                  status === 'offline'
                    ? t('agentCliUpdate.hostOffline', 'Offline')
                    : status === 'checking'
                      ? t('agentCliUpdate.hostChecking', 'Checking…')
                      : t('agentCliUpdate.hostUnknown', 'Unknown')
                return (
                  <div
                    key={host.hostKey}
                    className="flex h-7 items-center gap-2 ps-7 pe-1 text-2xs text-muted-foreground"
                  >
                    {host.hostKey === '' ? (
                      <Monitor className="size-3 shrink-0" />
                    ) : (
                      <Server className="size-3 shrink-0" />
                    )}
                    <span className="min-w-0 truncate">
                      {host.label ?? t('agentCliUpdate.thisComputer', 'This computer')}
                    </span>
                    <span className="ms-auto shrink-0">{text}</span>
                  </div>
                )
              }
              if (host.row) {
                return (
                  <AgentCliUpdateListRow
                    key={host.hostKey}
                    row={host.row}
                    hostLabel={host.label}
                    hostOnly
                    hideUpdate={available.length > 1}
                    onUpdate={onUpdate}
                  />
                )
              }
              return (
                <div
                  key={host.hostKey}
                  className="flex h-7 items-center gap-2 ps-7 pe-1 text-2xs text-muted-foreground"
                >
                  {host.hostKey === '' ? (
                    <Monitor className="size-3 shrink-0" />
                  ) : (
                    <Server className="size-3 shrink-0" />
                  )}
                  <span className="min-w-0 truncate">
                    {host.label ?? t('agentCliUpdate.thisComputer', 'This computer')}
                  </span>
                  <span className="ms-auto shrink-0">
                    {host.updated?.[agent]
                      ? t('agentCliUpdate.updated', 'Updated')
                      : t('agentCliUpdate.noUpdateReported', 'No update reported')}
                  </span>
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
