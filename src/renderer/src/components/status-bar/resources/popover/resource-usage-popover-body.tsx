import React, { type Dispatch, type SetStateAction } from 'react'
import {
  ArrowDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Folder,
  Search,
  Terminal
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { MemorySnapshot } from '../../../../../../shared/diagnostics/process-stats-types'
import type {
  UnifiedProjectGroup,
  UnifiedSessionRow
} from '../workspace-attribution/resource-usage-merge-types'
import type { SortOption } from './resource-usage-resource-tree'
import { ResourceTree } from './resource-usage-resource-tree'
import {
  AppSection,
  CPU_COLUMN_CLS,
  MEM_COLUMN_CLS,
  METRIC_COLUMNS_CLS,
  RESOURCE_ROW_CLS,
  RESOURCE_SCROLL_CLS,
  ResourceRowLead
} from './resource-usage-metrics'
import type { getResourceMemoryMetricCopy } from './resource-memory-metric-copy'
import { BrowserProcessesRow, SharedAgentProcessesRow } from './resource-usage-chat-row'

function TreeToolbarButton({
  label,
  onClick,
  children
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon-xs" variant="muted-field-icon" onClick={onClick} aria-label={label}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export function renderResourceUsagePopoverBody(
  {
    setPopoverBodyNode,
    overview,
    workspaceFilter,
    setWorkspaceFilter,
    setAllCollapsed,
    unifiedRepos,
    resourceSnapshot,
    sortOption,
    setSortOption,
    memoryMetricCopy,
    collapsedRepos,
    toggleRepo,
    collapsedWorktrees,
    activeWorktreeId,
    toggleWorktree,
    navigateToWorktree,
    navigateToTab,
    openChat,
    sharedAgentUsage,
    deleteWorktree,
    handleKillSession,
    appCollapsed,
    setAppCollapsed,
    daemonUnreachable
  }: {
    setPopoverBodyNode: (node: HTMLDivElement | null) => void
    /** Owner split and machine cards, scrolled with the list so the popover has one scroll. */
    overview: React.ReactNode
    workspaceFilter: string
    setWorkspaceFilter: (value: string) => void
    setAllCollapsed: (collapsed: boolean) => void
    unifiedRepos: UnifiedProjectGroup[]
    resourceSnapshot: MemorySnapshot | null
    sortOption: SortOption
    setSortOption: Dispatch<SetStateAction<SortOption>>
    memoryMetricCopy: ReturnType<typeof getResourceMemoryMetricCopy>
    collapsedRepos: Set<string>
    toggleRepo: (repoId: string) => void
    collapsedWorktrees: Set<string>
    activeWorktreeId: string | null
    toggleWorktree: (worktreeId: string) => void
    navigateToWorktree: (worktreeId: string) => void
    navigateToTab: (tabId: string, paneKey: string | null) => void
    openChat: (worktreeId: string, agentSessionId: string, runtimeHostId?: string) => void
    sharedAgentUsage: { cpu: number; memory: number } | null
    deleteWorktree: (worktreeId: string) => void
    handleKillSession: (session: UnifiedSessionRow) => void
    appCollapsed: boolean
    setAppCollapsed: Dispatch<SetStateAction<boolean>>
    daemonUnreachable: boolean
  },
  t: Translate = translate
): React.JSX.Element {
  const browserProcesses =
    resourceSnapshot?.browserProcesses &&
    (resourceSnapshot.browserProcesses.memory > 0 || resourceSnapshot.browserProcesses.cpu > 0)
      ? resourceSnapshot.browserProcesses
      : null
  const listsNothing =
    unifiedRepos.length === 0 && sharedAgentUsage === null && browserProcesses === null
  return (
    <div
      ref={setPopoverBodyNode}
      tabIndex={-1}
      className="flex min-h-8 flex-1 flex-col outline-none"
    >
      {/* Why one scroll: the overview scrolls with the list; the sort header and filter stick above the rows. */}
      <div className={cn('min-h-0 flex-1', RESOURCE_SCROLL_CLS)}>
        {overview}
        {(unifiedRepos.length > 0 || resourceSnapshot) && (
          <div className="sticky top-0 z-10 border-y border-border bg-floating-surface">
            {unifiedRepos.length > 0 && (
              <div className="flex items-center gap-1 pt-1.5 pr-2 pl-3">
                <div className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                  />
                  <Input
                    type="search"
                    value={workspaceFilter}
                    onChange={(event) => setWorkspaceFilter(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape' && workspaceFilter !== '') {
                        event.stopPropagation()
                        setWorkspaceFilter('')
                      }
                    }}
                    placeholder={t(
                      'resourceManager.tree.filterPlaceholder',
                      'Filter projects, workspaces, terminals'
                    )}
                    aria-label={t('resourceManager.tree.filter', 'Filter workspaces')}
                    density="compact"
                    inset="leadingIcon"
                    className="h-6"
                  />
                </div>
                <TreeToolbarButton
                  label={t('resourceManager.tree.expandAll', 'Expand all')}
                  onClick={() => setAllCollapsed(false)}
                >
                  <ChevronsUpDown />
                </TreeToolbarButton>
                <TreeToolbarButton
                  label={t('resourceManager.tree.collapseAll', 'Collapse all')}
                  onClick={() => setAllCollapsed(true)}
                >
                  <ChevronsDownUp />
                </TreeToolbarButton>
              </div>
            )}
            <div className="flex h-7 shrink-0 items-center gap-2 pr-2 pl-3 text-2xs text-muted-foreground">
              <div className="flex min-w-0 flex-1">
                <SortHeaderButton
                  active={sortOption === 'name'}
                  onClick={() => setSortOption('name')}
                  label={t(
                    'auto.components.status.bar.ResourceUsageStatusSegment.2aa2de6cb9',
                    'Name'
                  )}
                  arrowFirst={false}
                />
              </div>
              <div className={METRIC_COLUMNS_CLS}>
                <SortHeaderButton
                  className={CPU_COLUMN_CLS}
                  active={sortOption === 'cpu'}
                  onClick={() => setSortOption('cpu')}
                  label={t(
                    'auto.components.status.bar.ResourceUsageStatusSegment.298f4be7f2',
                    'CPU'
                  )}
                />
                <SortHeaderButton
                  className={MEM_COLUMN_CLS}
                  active={sortOption === 'memory'}
                  onClick={() => setSortOption('memory')}
                  label={memoryMetricCopy.columnLabel}
                />
              </div>
            </div>
          </div>
        )}
        <div className="py-1 pl-1">
          {unifiedRepos.length > 0 && (
            <ResourceTree
              repos={unifiedRepos}
              filter={workspaceFilter}
              sortOption={sortOption}
              collapsedRepos={collapsedRepos}
              toggleRepo={toggleRepo}
              collapsedWorktrees={collapsedWorktrees}
              activeWorktreeId={activeWorktreeId}
              toggleWorktree={toggleWorktree}
              navigateToWorktree={navigateToWorktree}
              navigateToTab={navigateToTab}
              onDelete={deleteWorktree}
              onKillSession={handleKillSession}
              onOpenChat={openChat}
            />
          )}
          {sharedAgentUsage && <SharedAgentProcessesRow usage={sharedAgentUsage} />}
          {browserProcesses && <BrowserProcessesRow usage={browserProcesses} />}

          {resourceSnapshot && (
            <AppSection
              app={resourceSnapshot.app}
              isCollapsed={appCollapsed}
              onToggle={() => setAppCollapsed((v) => !v)}
            />
          )}

          {/* Why: after the always-present Orca row, on the text edge, so it reads as a note rather than a row. */}
          {listsNothing && resourceSnapshot && (
            <p className="px-2 py-1.5 text-2xs text-muted-foreground">
              {t('resourceManager.noWorkspacesRunning', 'No workspaces or agents running')}
            </p>
          )}

          {!resourceSnapshot && !daemonUnreachable && (
            <div className={cn(RESOURCE_ROW_CLS, 'text-muted-foreground hover:bg-transparent')}>
              <ResourceRowLead level={0}>
                {t('auto.components.status.bar.ResourceUsageStatusSegment.888dad8c55', 'Loading…')}
              </ResourceRowLead>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** A sortable column label; the sorted column shows a down arrow rather than bold text. */
function SortHeaderButton({
  active,
  onClick,
  label,
  className,
  arrowFirst = true
}: {
  active: boolean
  onClick: () => void
  label: string
  className?: string
  arrowFirst?: boolean
}): React.JSX.Element {
  const arrow = active ? <ArrowDown className="size-3 shrink-0" aria-hidden /> : null
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-0.5 transition-colors hover:text-foreground',
        arrowFirst && 'justify-end',
        active && 'text-foreground',
        className
      )}
      aria-pressed={active}
    >
      {arrowFirst && arrow}
      {label}
      {!arrowFirst && arrow}
    </button>
  )
}

/** Footer rows in the list's row style: orphan terminals (when any) and workspace cleanup. Space follows them. */
export function renderResourceUsagePopoverFooter(
  {
    handleOpenWorkspaceCleanup,
    orphanCount,
    handleKillOrphans
  }: {
    handleOpenWorkspaceCleanup: () => void
    orphanCount: number
    handleKillOrphans: () => Promise<void>
  },
  t: Translate = translate
): React.JSX.Element {
  return (
    <>
      {orphanCount > 0 ? (
        <div className={RESOURCE_ROW_CLS}>
          <ResourceRowLead level={0} icon={<Terminal className="size-3" aria-hidden />}>
            <span className="min-w-0 flex-1 truncate">
              {t('resourceManager.terminalsWithNoTab', '{{count}} terminals with no tab', {
                count: orphanCount,
                defaultValue_one: '{{count}} terminal with no tab'
              })}
            </span>
          </ResourceRowLead>
          <Button
            variant="ghost"
            size="xs"
            className="-mr-2 shrink-0"
            onClick={() => void handleKillOrphans()}
            aria-label={t(
              'resourceManager.endTerminalsWithNoTab',
              'End {{count}} terminals with no tab',
              {
                count: orphanCount,
                defaultValue_one: 'End {{count}} terminal with no tab'
              }
            )}
          >
            {t('resourceManager.pty.endShort', 'End')}
          </Button>
        </div>
      ) : null}
      <button
        type="button"
        onClick={handleOpenWorkspaceCleanup}
        className={cn(RESOURCE_ROW_CLS, 'w-full text-left')}
      >
        <ResourceRowLead level={0} icon={<Folder className="size-3" aria-hidden />}>
          <span className="min-w-0 flex-1 truncate">
            {t(
              'auto.components.status.bar.ResourceUsageStatusSegment.92924a14e3',
              'Clean up workspaces'
            )}
          </span>
        </ResourceRowLead>
        {/* Why: the chevron glyph is inset in its box; pull it out so it ends on the 12px edge. */}
        <ChevronRight className="-mr-1 size-3 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    </>
  )
}
