import { USAGE_POPOVER_COLLISION_PADDING } from './usage/usage-popover-collision-padding'
import React, { useId, useMemo, useRef, useState } from 'react'
import { lazyWithPreload } from '@/app-shell/startup/lazy-with-retry'
import { RefreshCw } from 'lucide-react'
import { RecoverableRenderErrorBoundary } from '@/components/error-boundaries/RecoverableRenderErrorBoundary'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { isKeyboardOrVirtualFocus } from '@/lib/keyboard/keyboard-input-modality'
import { STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS } from './composition/status-bar-context-menu-policy'
import { StatusBarUsageEmptyCta } from './usage/StatusBarUsageEmptyCta'
import { UsagePreviewDescription } from './usage/usage-preview-description'
import { isUsageDialogTarget, isUsageOptionsMenuTarget } from './usage/status-bar-menu-handoff'
import {
  ClippedRowProviderSegment,
  ProviderSegment,
  isUsageUrgent
} from './usage/StatusBarProviderSegment'
import { UsageOverflowChip } from './usage/usage-overflow-chip'
import { getUsageChipDescription } from './usage/UsageErrorAlert'
import {
  USAGE_ROW_LEVELS,
  chooseUsageRowLayout,
  type UsageChipFacts,
  type UsageRowLayout,
  usageChipsInFoldOrder
} from './composition/status-bar-usage-collapse'
import { useUsageRowWidths } from './composition/use-usage-row-widths'
import { formatUsageChipReading } from './usage/usage-chip-title'
import { UsageReadingSurface } from './usage/UsageReadingTooltip'
import { UsageUnitLabel, usageChipShowsPercentage } from './usage/usage-unit-label'
import { sortUsageRosterProviders } from './usage/usage-headline-sections'
import { useResetExpiryClock } from './usage/useResetCountdownClock'
import { usageResetTimes } from '../../../../shared/agent-usage/rate-limits/without-reset-windows'
import { useWaitingUsageRows, withUnreadChipWidths } from './usage/usage-row-shape'
import { UsageWaitingChip } from './usage/UsageRosterSkeleton'
import { usageAfterReset } from '../../../../shared/agent-usage/display/usage-after-reset'
import type { useStatusBarController } from './composition/use-status-bar-controller'
import { getUsageOwnerHostScope } from './usage/use-owner-usage-rate-limits'
import { useAllHostUsageSessions } from './usage/use-all-host-usage-sessions'
import { sessionsInScope } from './usage/usage-account-sessions'
import {
  chipAgentSessions,
  readingOfUnlisted,
  routedAccountsForChip
} from './composition/nine-router-routed-rows'
import { isConfirmedSignedOut } from './usage/usage-roster-row-state'
import { isOwnerNotSetUpPlaceholder } from './usage/owner-usage-rate-limits'
import { NineRouterUsageChip } from './usage/NineRouterUsageChip'
import { useNineRouterStatus } from '@/runtime/provider-accounts/observations/use-nine-router-status'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { UsageRowChip } from './composition/status-bar-usage-chips'
import { getUsageChipOrderKey } from './composition/status-bar-usage-order'
import { SortableUsageChipStrip, useUsageChipStripReorder } from './usage/UsageOrderSortable'
import type { StatusBarUsageView } from './usage/status-bar-usage-view'

type StatusBarController = NonNullable<ReturnType<typeof useStatusBarController>>

// A failed menu chunk stays inside the menu's own boundary instead of reloading the window.
const StatusBarUsageMenuPanel = lazyWithPreload(
  () =>
    import('./usage/StatusBarUsageMenuPanel').then((module) => ({
      default: module.StatusBarUsageMenuPanel
    })),
  { reloadKey: 'status-bar-usage-menu', canRecover: () => false }
)

function UsageRosterChunkFallback({
  rowCount,
  compact
}: {
  rowCount: number
  compact: boolean
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div aria-busy="true" className="w-full text-xs">
      <span role="status" className="sr-only">
        {t('auto.components.status.bar.UsageRosterPanel.loadingUsage', 'Loading usage…')}
      </span>
      <div aria-hidden="true" className="animate-pulse motion-reduce:animate-none">
        <div className="flex items-center justify-between gap-2 px-3.5 pb-2 pt-3">
          <div className="flex items-center gap-1.5">
            <div className="h-4 w-12 rounded bg-muted-foreground/15" />
            <div className="h-3 w-16 rounded bg-muted-foreground/15" />
          </div>
          <div className="flex items-center gap-1">
            <div className="size-5 rounded bg-muted-foreground/15" />
            <div className="size-5 rounded bg-muted-foreground/15" />
          </div>
        </div>
        <div className="border-t border-border/70" />
        <div>
          {Array.from({ length: rowCount }, (_, index) => (
            <div key={index} className="flex flex-col gap-1 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5">
                <span className="size-5 shrink-0 rounded-md bg-muted-foreground/15" />
                <span className="h-3 w-20 rounded bg-muted-foreground/15" />
                {compact ? (
                  <span className="ml-auto flex items-center gap-2">
                    <span className="h-2 w-7 rounded bg-muted-foreground/15" />
                    <span className="h-[5px] w-[30px] rounded-full bg-muted-foreground/15" />
                    <span className="h-2.5 w-7 rounded bg-muted-foreground/15" />
                  </span>
                ) : (
                  <span className="h-2.5 w-16 rounded bg-muted-foreground/15" />
                )}
              </div>
              {compact ? null : (
                <div className="flex h-4 items-center gap-2.5 pl-[30px]">
                  <span className="h-2 w-16 rounded bg-muted-foreground/15" />
                  <span className="h-2 w-16 rounded bg-muted-foreground/15" />
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="border-t border-border/70" />
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <div className="h-3.5 w-32 rounded bg-muted-foreground/15" />
          <div className="size-3.5 rounded bg-muted-foreground/15" />
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <div className="h-3.5 w-28 rounded bg-muted-foreground/15" />
          <div className="size-3.5 rounded bg-muted-foreground/15" />
        </div>
      </div>
    </div>
  )
}

type UsageAreaProps = {
  view: StatusBarUsageView
  menu?: StatusBarController
}

/** The status bar's usage chips, their roster popover and the refresh button. */
export function StatusBarUsageArea(props: UsageAreaProps): React.JSX.Element {
  if (!props.menu) {
    return <UsageArea {...props} />
  }
  return (
    <UsageReadingSurface>
      <UsageArea {...props} />
    </UsageReadingSurface>
  )
}

function UsageArea({ view, menu }: UsageAreaProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const [usageAreaRef, measuredWidths] = useUsageRowWidths()
  const {
    answeredUsageProviders: readings,
    anyFetching,
    anyVisible,
    isEmptyUsageState,
    isRefreshing,
    nineRouter,
    localRosters,
    remoteOwner,
    usageChips: chipReadings,
    statusBarUsageWindows,
    statusBarUsageOrder,
    setStatusBarUsageOrder,
    showEmptyUsageCta,
    statusBarUsageMode,
    usageLoading,
    usageSurface,
    usagePercentageDisplay
  } = view
  const usageMenuOpen = menu?.usageMenuOpen ?? false
  const now = useResetExpiryClock(
    [...readings, ...chipReadings.map((chip) => chip.p)].flatMap(usageResetTimes)
  )
  // Why useMemo: the hooks below stop the compiler caching this, which would redraw every measuring chip.
  const rosterProviders = useMemo(
    () => sortUsageRosterProviders(readings.map((p) => usageAfterReset(p, now))),
    [readings, now]
  )
  const usageChips = useMemo(
    () => chipReadings.map((chip) => ({ ...chip, p: usageAfterReset(chip.p, now) })),
    [chipReadings, now]
  )
  const levelMode = (level: number) =>
    USAGE_ROW_LEVELS[level]?.tightestOnly ? 'compact' : statusBarUsageMode
  const chipFacts: UsageChipFacts[] = usageChips.map(({ id, p }) => ({
    id,
    urgent: isUsageUrgent(p),
    percentage: [
      usageChipShowsPercentage(p, levelMode(0), t),
      usageChipShowsPercentage(p, levelMode(1), t),
      usageChipShowsPercentage(p, levelMode(2), t)
    ]
  }))
  const waiting = useWaitingUsageRows(usageChips, chipFacts, view)
  const allChips = usageChipsInFoldOrder(usageChips, chipFacts, waiting)
  const usageWidths = measuredWidths && withUnreadChipWidths(measuredWidths, waiting)
  const usageLayout: UsageRowLayout = usageWidths
    ? chooseUsageRowLayout(usageWidths, allChips)
    : { level: 0, collapsed: [] }
  const usageMode = levelMode(usageLayout.level)
  const usageCompact = USAGE_ROW_LEVELS[usageLayout.level]?.compact ?? false
  const shownChips = usageChips.filter((chip) => !usageLayout.collapsed.includes(chip.id))
  const hiddenChips = usageChips.filter((chip) => usageLayout.collapsed.includes(chip.id))
  const shownWaiting = waiting.filter((row) => !usageLayout.collapsed.includes(row.chip.id))
  const hiddenWaiting = waiting.filter((row) => usageLayout.collapsed.includes(row.chip.id))
  const shownChipOrderKeys = shownChips.map(getUsageChipOrderKey)
  const chipReorder = useUsageChipStripReorder({
    allKeys: usageChips.map(getUsageChipOrderKey),
    savedOrder: statusBarUsageOrder,
    onOrderChange: setStatusBarUsageOrder,
    menuOpen: usageMenuOpen,
    onMenuOpenChange: (open) => menu?.handleUsageMenuOpenChange(open)
  })
  const showUnitLabel =
    shownChips.some(({ p }) => usageChipShowsPercentage(p, usageMode, t)) ||
    shownWaiting.some((row) => row.chip.percentage[usageLayout.level])
  // Why: chips show errors as bare alerts, so the menu button carries their messages for keyboard users.
  const alertDescriptionId = useId()
  const alertDescription = rosterProviders
    .map((p) => getUsageChipDescription(p, t))
    .filter(Boolean)
    .join('. ')
  const readingsId = useId()
  const [readingsSpoken, setReadingsSpoken] = useState(false)
  // Why on focus: the hover tooltips sit on the chips, which keyboard and screen reader focus never enter.
  const describeReadings = (): string =>
    rosterProviders
      .filter((p) => !getUsageChipDescription(p, t))
      .map((p) => formatUsageChipReading(p, usagePercentageDisplay, t, intlLocale, { named: true }))
      .join('. ')
  // Why the setting, not usageMode: the measured gap and label must not depend on the layout choice.
  const compactBar = statusBarUsageMode === 'compact'
  const sessionOwner = getUsageOwnerHostScope(remoteOwner)
  const { sessions, everySession } = useAllHostUsageSessions(sessionOwner, localRosters)
  // Why not WSL: its launches never use the 9router, and this device's is not the distro's.
  const router = useNineRouterStatus(remoteOwner?.wslDistro ? null : sessionOwner).status
  const aliases = useAppStoreKey('settings', (settings) => settings?.nineRouterAccountAliases)
  // Why: a signed-out or not-set-up row opens no panel, so nothing inside it would be seen.
  const detailed = usageChips.filter(
    ({ p }) => !isOwnerNotSetUpPlaceholder(p) && !isConfirmedSignedOut(p)
  )
  const chipRouted = (chip: UsageRowChip) =>
    router ? routedAccountsForChip(chip, detailed, router.accounts, aliases) : []
  // Why all or none: the items hold every account between them; only a bar with no item to open
  // leaves them for the summary.
  const shownInItems = detailed.length > 0 ? (router?.accounts ?? []) : []
  const unlisted = detailed.length > 0 ? [] : (router?.accounts ?? [])
  const chipSessions = (chip: UsageRowChip) => {
    const own = sessionsInScope(sessions, {
      provider: chip.p.provider,
      accountKey: chip.accountKey,
      selected: chip.selected,
      accountIdentity: chip.accountIdentity
    })
    return router ? chipAgentSessions(own, everySession, shownInItems, chipRouted(chip)) : own
  }
  const usageTriggerRef = useRef<HTMLDivElement>(null)
  const lastMenuInputWasPointerRef = useRef(false)

  // Why: usage gives way first, but keeps enough width to stay clickable; its popover holds
  // every provider. Its form is chosen from widths measured off-layout (see useUsageRowWidths).
  return (
    <div
      ref={usageAreaRef}
      data-usage-area=""
      className={cn(
        'relative flex flex-1 items-center overflow-clip [overflow-clip-margin:3px] text-[11px]',
        usageSurface === 'menu' ? 'min-w-16' : 'min-w-0'
      )}
    >
      <div
        data-usage-row=""
        aria-hidden={!menu || undefined}
        inert={!menu}
        className="flex shrink-0 items-center gap-3"
      >
        {isEmptyUsageState ? (
          showEmptyUsageCta ? (
            <StatusBarUsageEmptyCta remoteOwner={remoteOwner} />
          ) : null
        ) : usageSurface === 'menu' ? (
          <DropdownMenu
            open={usageMenuOpen}
            onOpenChange={menu?.handleUsageMenuOpenChange}
            modal={false}
          >
            <DropdownMenuTrigger asChild>
              <div
                ref={usageTriggerRef}
                role="button"
                tabIndex={0}
                data-usage-trigger=""
                onPointerEnter={StatusBarUsageMenuPanel.preload}
                onFocus={() => {
                  void StatusBarUsageMenuPanel.preload()
                  setReadingsSpoken(isKeyboardOrVirtualFocus())
                }}
                onBlur={() => setReadingsSpoken(false)}
                className={cn(
                  'inline-flex cursor-pointer items-center rounded px-1 py-0.5',
                  compactBar ? 'gap-3.5' : 'gap-3'
                )}
                aria-label={t('auto.components.status.bar.UsageRosterPanel.title', 'Usage')}
                aria-describedby={`${alertDescription ? `${alertDescriptionId} ` : ''}${readingsId}`}
                {...chipReorder.triggerProps}
              >
                {alertDescription ? (
                  <span id={alertDescriptionId} className="sr-only">
                    {alertDescription}
                  </span>
                ) : null}
                <span id={readingsId} className="sr-only">
                  {[readingsSpoken && describeReadings(), remoteOwner?.label]
                    .filter(Boolean)
                    .join('. ')}
                </span>
                {showUnitLabel ? (
                  <span className="inline-flex" title={remoteOwner?.label}>
                    <UsageUnitLabel display={usagePercentageDisplay} />
                  </span>
                ) : null}
                {/* A picked machine with no usage still needs something to click. */}
                {allChips.length === 0 ? (
                  <span className="text-muted-foreground" title={remoteOwner?.label}>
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
                {shownWaiting.map((row) => (
                  <UsageWaitingChip
                    key={row.chip.id}
                    shape={row}
                    width={usageWidths?.chips[row.chip.id]?.[usageLayout.level]}
                    compactBar={compactBar}
                  />
                ))}
                {usageLayout.collapsed.length > 0 ? (
                  <UsageOverflowChip
                    hidden={hiddenChips}
                    waitingNames={hiddenWaiting.map((row) => row.name)}
                    chipCount={allChips.length}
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
                menu?.usageMenuFocusHandoff.onPointerDownOutside()
              }}
              onPointerDown={() => {
                lastMenuInputWasPointerRef.current = true
              }}
              onKeyDown={() => {
                lastMenuInputWasPointerRef.current = false
              }}
              onCloseAutoFocus={(event) => {
                menu?.usageMenuFocusHandoff.onCloseAutoFocus(event)
                const closedByPointer = lastMenuInputWasPointerRef.current
                lastMenuInputWasPointerRef.current = false
                if (event.defaultPrevented || !closedByPointer) {
                  return
                }
                // Why: Radix's restore makes Chromium draw a focus ring after a mouse pick; keep it for keyboard closes only.
                event.preventDefault()
                usageTriggerRef.current?.focus({ preventScroll: true, focusVisible: false })
              }}
            >
              <RecoverableRenderErrorBoundary
                boundaryId="status-bar.usage-menu"
                surface="overlay"
                compact
              >
                {menu ? (
                  <StatusBarUsageMenuPanel.WithFallback
                    recoveryEnabled={false}
                    fallback={
                      <UsageRosterChunkFallback
                        rowCount={Math.max(1, rosterProviders.length + waiting.length)}
                        compact={compactBar}
                      />
                    }
                    controller={menu}
                    sessionOwner={sessionOwner}
                    chipSessions={chipSessions}
                    chipRouted={chipRouted}
                    loading={{ isLoading: usageLoading, waiting }}
                  />
                ) : null}
              </RecoverableRenderErrorBoundary>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {anyVisible && !isEmptyUsageState && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                data-usage-refresh=""
                onClick={menu?.handleRefresh}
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
        {/* An older or unreachable 9router keeps what it showed; so does a bar with no item to open. */}
        {router === null || unlisted.length > 0 ? (
          <NineRouterUsageChip
            sessions={sessions}
            reading={nineRouter ?? (unlisted.length > 0 ? readingOfUnlisted(unlisted) : nineRouter)}
          />
        ) : null}
      </div>
      {!menu ? (
        <UsagePreviewDescription view={view} items={rosterProviders} mode={usageMode} now={now} />
      ) : null}
      {allChips.length > 0 ? (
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
              chipCount={allChips.length}
              display={usagePercentageDisplay}
            />
          </span>
        </div>
      ) : null}
    </div>
  )
}
