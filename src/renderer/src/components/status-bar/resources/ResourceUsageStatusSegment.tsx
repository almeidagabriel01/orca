import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Activity, Sparkles, Terminal } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { ResourcePtyPanel, type ResourcePtyEndAllConfirmation } from './pty/ResourcePtyPanel'
import { ResourcePtyEndAllDialog } from './pty/ResourcePtyEndAllDialog'
import React, { useRef, useState } from 'react'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { DaemonActionDialog } from '../../shared/useDaemonActions'
import { STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS } from '../composition/status-bar-context-menu-policy'
import { useResourceUsageStatusController } from './use-resource-usage-status-controller'
import { useHeavyQueueChips } from './chips/use-heavy-queue-chips'
import { renderResourceUsageStatusTrigger } from './popover/resource-usage-status-trigger'
import {
  renderDaemonUnreachableBanner,
  renderResourceUsagePopoverHeaderActions,
  renderResourceUsageSummary
} from './popover/resource-usage-popover-summary'
import { renderResourceUsagePopoverBody } from './popover/resource-usage-popover-body'
import {
  OrphanTerminalsBanner,
  ResourceUsageCleanupPanel
} from './popover/resource-usage-cleanup-panel'
import { renderResourceUsageKillDialog } from './popover/resource-usage-kill-dialog'
import { AllHostCards } from './popover/resource-all-host-cards'
import { setAllHostSectionsCollapsed } from './popover/resource-host-section'
import { HostRecoveryBlock } from './popover/resource-usage-host-notice-row'
import { LocalOnlyGate } from './popover/resource-usage-machine-scope'
import { UsageMachineSwitcher } from '../usage/UsageMachineSwitcher'

export const ResourceUsageStatusSegment = React.memo(
  function ResourceUsageStatusSegment(): React.JSX.Element {
    const t = useTranslate()
    const intlLocale = useIntlLocale()
    const controller = useResourceUsageStatusController()
    const heavyQueueHosts = useHeavyQueueChips()
    const popoverRef = useRef<HTMLDivElement>(null)
    const [endAllConfirmation, setEndAllConfirmation] =
      useState<ResourcePtyEndAllConfirmation | null>(null)
    const {
      open,
      setOpen,
      sortOption,
      setSortOption,
      collapsedRepos,
      collapsedWorktrees,
      appCollapsed,
      setAppCollapsed,
      activeWorktreeId,
      killConfirm,
      setKillConfirm,
      killing,
      setPopoverBodyNode,
      daemonActions,
      resourceSnapshot,
      memoryUnavailable,
      serverEnvironmentId,
      serverProblem,
      spaceScanReady,
      recordFeatureInteraction,
      unifiedRepos,
      teammateRows,
      orphanCount,
      triggerSessionCount,
      memoryMetricCopy,
      ownerSplit,
      hostSummaries,
      commitToneClass,
      commitBadgeLabel,
      daemonUnreachable,
      sessionsOnlyError,
      resourceManagerTooltipLines,
      resourceManagerAriaLabel,
      toggleRepo,
      toggleWorktree,
      navigateToWorktree,
      navigateToTab,
      openChat,
      takeChatOpenedClose,
      sharedAgentUsage,
      deleteWorktree,
      handleOpenWorkspaceCleanup,
      handleKillSession,
      handleKillOrphans,
      endingOrphans,
      runKillConfirmed,
      openSpaceResults
    } = controller

    return (
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            takeChatOpenedClose()
            recordFeatureInteraction('resource-manager')
          }
          setOpen(nextOpen)
        }}
      >
        {renderResourceUsageStatusTrigger(
          {
            daemonUnreachable,
            resourceManagerAriaLabel,
            spaceScanReady,
            commitToneClass,
            triggerSessionCount,
            orphanCount,
            resourceManagerTooltipLines,
            heavyQueueHosts
          },
          t
        )}

        <PopoverContent
          ref={popoverRef}
          side="top"
          align="end"
          sideOffset={8}
          {...STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS}
          className="flex h-[min(46rem,var(--radix-popover-content-available-height))] w-[30rem] max-w-[calc(100vw-2rem)] flex-col"
          tone="solid"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => {
            if (takeChatOpenedClose()) {
              event.preventDefault()
            }
          }}
          // Why: activating a tab focuses xterm's DOM node; Radix would read that as focus-outside and close. Outside-click and Escape still close.
          onFocusOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            if (killConfirm || endAllConfirmation) {
              event.preventDefault()
            }
          }}
        >
          <Tabs
            value={controller.selectedTab}
            onValueChange={controller.setSelectedTab}
            className="min-h-0 flex-1"
          >
            {/* Why: one child, so the header row sits flush on the content; the tabs are the header, with no separate title bar. */}
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex h-10 shrink-0 items-stretch justify-between gap-2 border-b border-border px-3">
                <TabsList variant="line" size="header">
                  <TabsTrigger value="resources">
                    <Activity aria-hidden="true" className="size-3" />
                    {t('resourceManager.resources', 'Resources')}
                  </TabsTrigger>
                  <TabsTrigger value="ptys">
                    <Terminal aria-hidden="true" className="size-3" />
                    {t('resourceManager.ptys', 'PTYs')}
                    {!serverEnvironmentId && controller.localPtyInventory.observedAt !== null && (
                      <span className="font-normal text-muted-foreground tabular-nums">
                        {controller.localPtyInventory.sessionInventory.count}
                      </span>
                    )}
                  </TabsTrigger>
                  <TabsTrigger value="cleanup">
                    <Sparkles aria-hidden="true" className="size-3" />
                    {t('resourceManager.cleanup.tab', 'Cleanup')}
                    {orphanCount > 0 ? (
                      <span className="rounded-full bg-status-warning-background px-1.5 py-0.5 text-[10px] leading-none font-semibold text-status-warning-text tabular-nums">
                        {orphanCount}
                      </span>
                    ) : spaceScanReady ? (
                      <span className="size-1.5 rounded-full bg-theme-accent" aria-hidden />
                    ) : null}
                  </TabsTrigger>
                </TabsList>
                <div className="flex items-center">
                  {renderResourceUsagePopoverHeaderActions(
                    {
                      daemonActions,
                      beforeMenu: controller.machine.hasOtherMachines && (
                        <UsageMachineSwitcher machine={controller.machine} iconOnly />
                      ),
                      serverShown: serverEnvironmentId !== null,
                      stale:
                        (controller.selectedTab === 'resources' ||
                          controller.selectedTab === 'cleanup') &&
                        !daemonUnreachable &&
                        sessionsOnlyError,
                      staleSince:
                        controller.resourcesObservedAt === null
                          ? null
                          : new Date(controller.resourcesObservedAt).toLocaleTimeString(intlLocale),
                      onRefresh: serverEnvironmentId
                        ? controller.selectedTab === 'resources'
                          ? controller.refreshResources
                          : undefined
                        : controller.selectedTab === 'ptys'
                          ? () => void controller.localPtyInventory.refreshSessions()
                          : controller.selectedTab === 'cleanup'
                            ? controller.refreshCleanupSessions
                            : controller.refreshResources
                    },
                    t
                  )}
                </div>
              </div>
              <TabsContent
                value="resources"
                className="flex min-h-0 flex-col data-[state=inactive]:hidden"
              >
                {controller.actionError && (
                  <p role="alert" className="px-3 py-2 text-xs text-destructive">
                    {controller.actionError}
                  </p>
                )}
                {daemonUnreachable && renderDaemonUnreachableBanner({ daemonActions }, t)}
                <OrphanTerminalsBanner
                  orphanCount={orphanCount}
                  endingOrphans={endingOrphans}
                  onEndOrphans={handleKillOrphans}
                  onOpenCleanup={() => controller.setSelectedTab('cleanup')}
                  t={t}
                />
                {renderResourceUsagePopoverBody(
                  {
                    setPopoverBodyNode,
                    overview: (
                      <>
                        {(ownerSplit || serverProblem) &&
                          renderResourceUsageSummary(
                            {
                              ownerSplit,
                              hostTotalMemory: resourceSnapshot?.host.totalMemory,
                              commitBadgeLabel,
                              commitToneClass,
                              agentsUnknown: controller.agentsUnknown,
                              unknownReason: controller.serverUnknownReason
                            },
                            t
                          )}
                        <AllHostCards
                          chosen={hostSummaries}
                          active={controller.resourceViewActive}
                          serverEnvironmentId={serverEnvironmentId}
                          serverLabel={controller.machine.shownLabel}
                          serverDownNotice={controller.serverUnknownReason}
                          localLabel={controller.localLabel}
                        />
                      </>
                    ),
                    workspaceFilter: controller.workspaceFilter,
                    setWorkspaceFilter: controller.setWorkspaceFilter,
                    // One control folds or opens everything: machines, their sections, projects and Orca.
                    setAllCollapsed: (collapsed) => {
                      setAllHostSectionsCollapsed(collapsed)
                      controller.setAllCollapsed(collapsed)
                      setAppCollapsed(collapsed)
                    },
                    unifiedRepos,
                    teammateRows,
                    resourceSnapshot,
                    memoryUnavailable,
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
                    daemonUnreachable,
                    hostRecovery:
                      serverEnvironmentId && serverProblem ? (
                        <HostRecoveryBlock
                          problem={serverProblem}
                          environmentId={serverEnvironmentId}
                          hostLabel={controller.machine.shownLabel ?? serverEnvironmentId}
                          onLeave={() => setOpen(false)}
                          onReconnected={controller.refreshResources}
                        />
                      ) : null
                  },
                  t
                )}
              </TabsContent>
              <TabsContent value="ptys" className="min-h-0 data-[state=inactive]:hidden">
                <LocalOnlyGate tab="ptys" controller={controller}>
                  <ResourcePtyPanel
                    active={controller.ptyViewActive}
                    inventory={controller.localPtyInventory}
                    actions={controller.ptyActions}
                    bindings={controller.ptySessionBindings}
                    worktrees={controller.allWorktrees}
                    repos={controller.repos}
                    projectGroups={controller.projectGroups}
                    runtimePaneTitlesByTabId={controller.runtimePaneTitlesByTabId}
                    liveTabs={controller.resourceSessionBindings.tabsByWorktree}
                    activityStamps={controller.ptyActivityStamps}
                    onNavigate={navigateToTab}
                    onConfirmEndAll={setEndAllConfirmation}
                  />
                </LocalOnlyGate>
              </TabsContent>
              <TabsContent
                value="cleanup"
                className="flex min-h-0 flex-col data-[state=inactive]:hidden"
              >
                <LocalOnlyGate tab="cleanup" controller={controller}>
                  <ResourceUsageCleanupPanel
                    orphanCount={orphanCount}
                    endingOrphans={endingOrphans}
                    actionError={controller.actionError}
                    onEndOrphans={handleKillOrphans}
                    onOpenWorkspaceCleanup={handleOpenWorkspaceCleanup}
                    onOpenSpaceResults={openSpaceResults}
                    t={t}
                  />
                </LocalOnlyGate>
              </TabsContent>
            </div>
          </Tabs>
        </PopoverContent>
        {/* Why: hoisted to a sibling of PopoverContent — nested, the Dialog unmounts with the popover mid-interaction and the kill-confirm flow disappears. */}
        {renderResourceUsageKillDialog(
          {
            killConfirm,
            setKillConfirm,
            killing,
            runKillConfirmed
          },
          t
        )}
        <ResourcePtyEndAllDialog
          confirmation={endAllConfirmation}
          onClose={() => setEndAllConfirmation(null)}
          disabled={
            controller.localPtyInventory.sessionsError || controller.localPtyInventory.rereading
          }
          popoverRef={popoverRef}
        />
        <DaemonActionDialog api={daemonActions} />
      </Popover>
    )
  }
)
