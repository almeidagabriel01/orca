import { Monitor, Server } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { agentCliProductName } from '@/components/agent-cli-update/agent-cli-product-name'
import { agentCliUpdateStartable } from '../../../../../shared/agent-launch/installation/agent-cli-update-runs'
import type { AgentCliUpdateGroup, AgentCliUpdateRow } from './AgentCliUpdateList'

type AgentCliUpdateRowProps = {
  row: AgentCliUpdateRow
  hostLabel: string | null
  onUpdate: (row: AgentCliUpdateRow) => void
  hostOnly?: boolean
  hideUpdate?: boolean
}

/** One entry per CLI, each listing every computer's row or result. */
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

/** A computer's icon and name, filling the row up to its trailing status or actions. */
export function AgentCliHostLabel({
  hostKey,
  label
}: {
  hostKey: string
  label: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const name = label ?? t('agentCliUpdate.thisComputer', 'This computer')
  const Icon = hostKey === '' ? Monitor : Server
  return (
    <>
      <Icon className="size-3 shrink-0 text-muted-foreground" />
      <span title={name} className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
        {name}
      </span>
    </>
  )
}

/** The CLI list grouped by provider: a heading per CLI, then each computer's row or result. */
export function AgentCliUpdateProviderList({
  groups,
  onUpdate,
  Row
}: {
  groups: readonly AgentCliUpdateGroup[]
  onUpdate: (row: AgentCliUpdateRow) => void
  Row: (props: AgentCliUpdateRowProps) => React.JSX.Element
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      {agentCliUpdatesByProvider(groups).map(({ agent, hosts }) => {
        const only = hosts.length === 1 ? hosts[0] : undefined
        if (only?.row && agentCliHostCanUpdate(only)) {
          return <Row key={agent} row={only.row} hostLabel={only.label} onUpdate={onUpdate} />
        }
        const product = agentCliProductName(agent, t, 'short')
        const available = hosts
          .filter(agentCliHostCanUpdate)
          .flatMap(({ row }) => (row && agentCliUpdateStartable(row) ? [row] : []))
        const updateHostsLabel =
          available.length === 2
            ? t('agentCliUpdate.updateBoth', 'Update both')
            : t('agentCliUpdate.updateHosts', 'Update hosts')
        return (
          <div key={agent}>
            <div className="flex h-9 items-center gap-2 px-2">
              <span className="inline-flex size-4 shrink-0 items-center justify-center">
                <AgentIcon agent={agent} size={14} />
              </span>
              <span title={product} className="min-w-0 flex-1 truncate text-[13px] text-foreground">
                {product}
              </span>
              {available.length > 1 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  data-attention-row-action=""
                  aria-label={t('statusBar.attention.actionFor', '{{action}}, {{name}}', {
                    action: updateHostsLabel,
                    name: product
                  })}
                  onClick={() => available.forEach(onUpdate)}
                >
                  {updateHostsLabel}
                </Button>
              ) : null}
            </div>
            {hosts.map((host) => {
              if (host.row && agentCliHostCanUpdate(host)) {
                return (
                  <Row
                    key={host.hostKey}
                    row={host.row}
                    hostLabel={host.label}
                    hostOnly
                    hideUpdate={available.length > 1}
                    onUpdate={onUpdate}
                  />
                )
              }
              const result =
                host.status === 'offline'
                  ? t('agentCliUpdate.hostOffline', 'Offline')
                  : host.status === 'checking'
                    ? t('agentCliUpdate.hostChecking', 'Checking…')
                    : host.status === 'unknown'
                      ? t('agentCliUpdate.hostUnknown', 'Unknown')
                      : host.updated?.[agent]
                        ? t('agentCliUpdate.updated', 'Updated')
                        : t('agentCliUpdate.noUpdateReported', 'No update reported')
              return (
                <div key={host.hostKey} className="flex h-7 items-center gap-2 ps-8 pe-2">
                  <AgentCliHostLabel hostKey={host.hostKey} label={host.label} />
                  <span className="shrink-0 text-2xs text-muted-foreground">{result}</span>
                </div>
              )
            })}
          </div>
        )
      })}
    </>
  )
}
