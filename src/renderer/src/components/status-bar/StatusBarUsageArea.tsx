import { USAGE_POPOVER_COLLISION_PADDING } from './usage/usage-popover-collision-padding'
import React, { useId } from 'react'
import { RefreshCw } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { UsageRosterPanel } from './usage/UsageRosterPanel'
import { STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS } from './composition/status-bar-context-menu-policy'
import { StatusBarUsageEmptyCta } from './usage/StatusBarUsageEmptyCta'
import { StatusBarUsageChangeNotices } from './usage/StatusBarUsageChangeNotices'
import { isUsageDialogTarget } from './usage/ProviderDetailsMenu'
import { renderUsageRowMenu } from './usage/render-usage-row-menu'
import { isUsageOptionsMenuTarget } from './usage/UsageOptionsMenu'
import {
  ClippedRowProviderSegment,
  ProviderSegment,
  isUsageUrgent
} from './usage/StatusBarProviderSegment'
import { NineRouterUsageChip } from './usage/NineRouterUsageChip'
import { UsageOverflowChip } from './usage/usage-overflow-chip'
import { getUsageChipDescription } from './usage/UsageErrorAlert'
import {
  USAGE_ROW_LEVELS,
  chooseUsageRowLayout,
  type UsageChipFacts,
  type UsageRowLayout
} from './composition/status-bar-usage-collapse'
import { useUsageRowWidths } from './composition/use-usage-row-widths'
import { UsageUnitLabel, usageChipShowsPercentage } from './usage/usage-unit-label'
import type { useStatusBarController } from './composition/use-status-bar-controller'
import { getUsageOwnerHostScope } from './usage/use-owner-usage-rate-limits'
import { useAllHostUsageSessions } from './usage/use-all-host-usage-sessions'
import { sessionsInScope } from './usage/usage-account-sessions'
import { UsageRowSessionsScope } from './usage/usage-agent-sessions-view'
import type { UsageRowChip } from './composition/status-bar-usage-chips'
import { getUsageChipOrderKey } from './composition/status-bar-usage-order'
import { SortableUsageChipStrip, useUsageChipStripReorder } from './usage/UsageOrderSortable'

type StatusBarController = NonNullable<ReturnType<typeof useStatusBarController>>

/** The status bar's usage chips, their roster popover and the refresh button. */
export function StatusBarUsageArea({
  controller
}: {
  controller: StatusBarController
}): React.JSX.Element {
  const t = useTranslate()
  const [usageAreaRef, usageWidths] = useUsageRowWidths()
  const {
    anyFetching,
    anyVisible,
    canSignInFromUsageRow,
    handleManageAccounts,
    handleOpenProviderAccounts,
    handleRefresh,
    handleRefreshProvider,
    handleUsageDetails,
    handleUsageMenuOpenChange,
    hasVisibleUsageMeters,
    isEmptyUsageState,
    isProviderRefreshing,
    isRefreshing,
    nineRouter,
    ownerUsage,
    localRosters,
    remoteOwner,
    rosterProviders,
    usageChips,
    hasSavedAccounts,
    statusBarUsageAccounts,
    setStatusBarUsageAccounts,
    statusBarUsageWindows,
    setStatusBarUsageWindows,
    statusBarUsageOrder,
    setStatusBarUsageOrder,
    setStatusBarUsageMode,
    showEmptyUsageCta,
    statusBarUsageMode,
    usageMachine,
    usageSurface,
    usageMenuFocusHandoff,
    usageMenuOpen,
    usagePercentageDisplay
  } = controller
  const levelMode = (level: number) =>
    USAGE_ROW_LEVELS[level]?.tightestOnly ? 'compact' : statusBarUsageMode
  // Why this order: chips fold from the end, so other accounts give way before any provider's selected one.
  const foldOrder = [
    ...usageChips.filter((chip) => chip.accountLabel === undefined || chip.selected),
    ...usageChips.filter((chip) => chip.accountLabel !== undefined && !chip.selected)
  ]
  const chipFacts: UsageChipFacts[] = foldOrder.map(({ id, p }) => ({
    id,
    urgent: isUsageUrgent(p),
    percentage: [
      usageChipShowsPercentage(p, levelMode(0), t),
      usageChipShowsPercentage(p, levelMode(1), t),
      usageChipShowsPercentage(p, levelMode(2), t)
    ]
  }))
  const usageLayout: UsageRowLayout = usageWidths
    ? chooseUsageRowLayout(usageWidths, chipFacts)
    : { level: 0, collapsed: [] }
  const usageMode = levelMode(usageLayout.level)
  const usageCompact = USAGE_ROW_LEVELS[usageLayout.level]?.compact ?? false
  const shownChips = usageChips.filter((chip) => !usageLayout.collapsed.includes(chip.id))
  const hiddenChips = usageChips.filter((chip) => usageLayout.collapsed.includes(chip.id))
  const shownChipOrderKeys = shownChips.map(getUsageChipOrderKey)
  const chipReorder = useUsageChipStripReorder({
    allKeys: usageChips.map(getUsageChipOrderKey),
    savedOrder: statusBarUsageOrder,
    onOrderChange: setStatusBarUsageOrder,
    menuOpen: usageMenuOpen,
    onMenuOpenChange: handleUsageMenuOpenChange
  })
  const showUnitLabel = shownChips.some(({ p }) => usageChipShowsPercentage(p, usageMode, t))
  // Why: chips show errors as bare alerts, so the menu button carries their messages for keyboard users.
  const alertDescriptionId = useId()
  const alertDescription = rosterProviders
    .map((p) => getUsageChipDescription(p, t))
    .filter(Boolean)
    .join('. ')
  // Why the setting, not usageMode: the measured gap and label must not depend on the layout choice.
  const compactBar = statusBarUsageMode === 'compact'
  const sessionOwner = getUsageOwnerHostScope(remoteOwner)
  const sessions = useAllHostUsageSessions(sessionOwner, localRosters)
  const chipSessions = (chip: UsageRowChip) =>
    sessionsInScope(sessions, {
      provider: chip.p.provider,
      accountKey: chip.accountKey,
      selected: chip.selected,
      accountIdentity: chip.accountIdentity
    })

  // Why: usage gives way first, but keeps enough width to stay clickable; its popover holds
  // every provider. Its form is chosen from widths measured off-layout (see useUsageRowWidths).
  return (
    <div
      ref={usageAreaRef}
      data-usage-area=""
      className={cn(
        'relative flex flex-1 items-center overflow-clip [overflow-clip-margin:3px] text-[11px]',
        hasVisibleUsageMeters ? 'min-w-16' : 'min-w-0'
      )}
    >
      <div data-usage-row="" className="flex shrink-0 items-center gap-3">
        {isEmptyUsageState ? (
          showEmptyUsageCta ? (
            <StatusBarUsageEmptyCta remoteOwner={remoteOwner} />
          ) : null
        ) : usageSurface === 'menu' ? (
          <StatusBarUsageChangeNotices hasVisibleUsageMeters={hasVisibleUsageMeters}>
            <DropdownMenu
              open={usageMenuOpen}
              onOpenChange={handleUsageMenuOpenChange}
              modal={false}
            >
              <DropdownMenuTrigger asChild>
                <div
                  role="button"
                  tabIndex={0}
                  data-usage-trigger=""
                  className={cn(
                    'inline-flex cursor-pointer items-center rounded px-1 py-0.5',
                    compactBar ? 'gap-3.5' : 'gap-3'
                  )}
                  aria-label={t('auto.components.status.bar.UsageRosterPanel.title', 'Usage')}
                  aria-describedby={alertDescription ? alertDescriptionId : undefined}
                  title={remoteOwner?.label}
                  {...chipReorder.triggerProps}
                >
                  {alertDescription ? (
                    <span id={alertDescriptionId} className="sr-only">
                      {alertDescription}
                    </span>
                  ) : null}
                  {showUnitLabel ? <UsageUnitLabel display={usagePercentageDisplay} /> : null}
                  {/* A picked machine with no usage still needs something to click. */}
                  {rosterProviders.length === 0 ? (
                    <span className="text-muted-foreground">
                      {t('auto.components.status.bar.UsageRosterPanel.title', 'Usage')}
                    </span>
                  ) : null}
                  <SortableUsageChipStrip
                    keys={shownChipOrderKeys}
                    onReorder={chipReorder.onReorder}
                    onMoveByOffset={chipReorder.onMoveByOffset}
                    onDragStateChange={chipReorder.onDragStateChange}
                    renderChip={(_key, index) => {
                      const chip = shownChips[index]!
                      return (
                        <ClippedRowProviderSegment
                          p={chip.p}
                          accountLabel={chip.accountLabel}
                          selected={chip.selected}
                          compact={usageCompact}
                          display={usagePercentageDisplay}
                          mode={usageMode}
                          windows={statusBarUsageWindows}
                          sessions={chipSessions(chip)}
                          readOn={chip.readOn}
                          note={chip.note}
                          barMode={statusBarUsageMode}
                          hostLabel={remoteOwner?.label}
                        />
                      )
                    }}
                  />
                  {hiddenChips.length > 0 ? (
                    <UsageOverflowChip
                      hidden={hiddenChips}
                      chipCount={usageChips.length}
                      display={usagePercentageDisplay}
                      hostLabel={remoteOwner?.label}
                    />
                  ) : null}
                </div>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                {...STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS}
                side="top"
                align="start"
                sideOffset={8}
                collisionPadding={USAGE_POPOVER_COLLISION_PADDING}
                variant="picker"
                className="w-[440px] max-w-[calc(100vw-1rem)]"
                onInteractOutside={(event) => {
                  if (isUsageDialogTarget(event.target) || isUsageOptionsMenuTarget(event.target)) {
                    event.preventDefault()
                  }
                }}
                onPointerDownOutside={(event) => {
                  if (isUsageDialogTarget(event.target) || isUsageOptionsMenuTarget(event.target)) {
                    event.preventDefault()
                    return
                  }
                  usageMenuFocusHandoff.onPointerDownOutside()
                }}
                onCloseAutoFocus={usageMenuFocusHandoff.onCloseAutoFocus}
              >
                <UsageRosterPanel
                  // Why: a WSL distro's accounts are managed on this device, so its rows stay actionable.
                  actionsAvailable={
                    remoteOwner === null ||
                    remoteOwner.environmentId !== null ||
                    remoteOwner.wslDistro !== undefined
                  }
                  providers={rosterProviders}
                  {...(usageChips.some((chip) => chip.accountLabel !== undefined)
                    ? { accountRows: usageChips }
                    : {})}
                  display={usagePercentageDisplay}
                  machine={usageMachine}
                  statusBarUsageMode={statusBarUsageMode}
                  onStatusBarUsageModeChange={setStatusBarUsageMode}
                  {...(hasSavedAccounts
                    ? {
                        usageAccounts: statusBarUsageAccounts,
                        onUsageAccountsChange: setStatusBarUsageAccounts
                      }
                    : {})}
                  usageWindows={statusBarUsageWindows}
                  onUsageWindowsChange={setStatusBarUsageWindows}
                  usageOrder={statusBarUsageOrder}
                  onUsageOrderChange={setStatusBarUsageOrder}
                  isRefreshing={isRefreshing || anyFetching}
                  onRefresh={handleRefresh}
                  isProviderRefreshing={isProviderRefreshing}
                  onRefreshProvider={(provider) => void handleRefreshProvider(provider)}
                  onOpenProvider={handleOpenProviderAccounts}
                  onSignIn={handleOpenProviderAccounts}
                  canSignIn={canSignInFromUsageRow}
                  onManageAccounts={handleManageAccounts}
                  onUsageDetails={handleUsageDetails}
                  sessionsForRow={chipSessions}
                  renderRow={(p, rowNode, entry, renderRowWithAction) => {
                    const menu = renderUsageRowMenu(
                      { ownerUsage, sessionOwner, hostLabel: remoteOwner?.label, t },
                      p,
                      rowNode,
                      entry,
                      renderRowWithAction
                    )
                    return menu === null ? null : (
                      <UsageRowSessionsScope sessions={chipSessions(entry)} owner={sessionOwner}>
                        {menu}
                      </UsageRowSessionsScope>
                    )
                  }}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          </StatusBarUsageChangeNotices>
        ) : null}
        {anyVisible && !isEmptyUsageState && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                data-usage-refresh=""
                onClick={handleRefresh}
                disabled={isRefreshing}
                className="p-0.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors disabled:opacity-40"
                aria-label={t(
                  'auto.components.status.bar.StatusBar.3325d996cb',
                  'Refresh rate limits'
                )}
              >
                <RefreshCw
                  size={11}
                  className={isRefreshing || anyFetching ? 'animate-spin' : ''}
                />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>
              {t('auto.components.status.bar.StatusBar.c8857b40f7', 'Refresh usage data')}
            </TooltipContent>
          </Tooltip>
        )}
        <NineRouterUsageChip sessions={sessions} reading={nineRouter} />
      </div>
      {hasVisibleUsageMeters ? (
        // Why: every chip in every form, never shown and never changed by the layout choice.
        <div
          aria-hidden="true"
          inert
          className="pointer-events-none invisible absolute left-0 top-0 flex w-max items-center"
        >
          <span data-measure-unit="" className="inline-flex">
            <UsageUnitLabel display={usagePercentageDisplay} />
          </span>
          {usageChips.flatMap((chip) =>
            USAGE_ROW_LEVELS.map((level, index) => (
              <span
                key={`${chip.id}-${index}`}
                data-measure-chip={chip.id}
                data-measure-level={index}
                className="inline-flex"
              >
                <ProviderSegment
                  p={chip.p}
                  accountLabel={chip.accountLabel}
                  selected={chip.selected}
                  compact={level.compact}
                  display={usagePercentageDisplay}
                  mode={levelMode(index)}
                  windows={statusBarUsageWindows}
                  barMode={statusBarUsageMode}
                  countdownActive={false}
                  measuring
                />
              </span>
            ))
          )}
          <span data-measure-more="" className="inline-flex">
            <UsageOverflowChip
              hidden={[]}
              chipCount={usageChips.length}
              display={usagePercentageDisplay}
            />
          </span>
        </div>
      ) : null}
    </div>
  )
}
