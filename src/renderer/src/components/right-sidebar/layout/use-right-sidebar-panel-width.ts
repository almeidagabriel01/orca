import { useAppStore } from '@/store/index'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { usePluginViewCaptureStore } from '@/store/plugins/capture/plugin-view-capture'
import {
  RIGHT_SIDEBAR_MIN_WIDTH,
  clampRightSidebarPanelWidth,
  computeMaxRightSidebarPanelWidth,
  selectRightSidebarActivityBarWidth,
  selectRightSidebarOccupiedWidth
} from './right-sidebar-width'
import { useWindowWidth } from './use-window-width'
import {
  SIDE_CHAT_PANEL_MIN_WIDTH,
  sideChatReservedWidth,
  setSideChatPanelWidth,
  useSideChatPanelWidth
} from './side-chat-panel-width'

/** The widest the panel may be now, and the width to draw. The saved width is not changed.
 *  A chat needs more room than the file panels, so the side chat keeps its own width and minimum. */
export function useRightSidebarPanelWidth(showsSideChat: boolean): {
  maxWidth: number
  renderedWidth: number
  minWidth: number
  setWidth: (width: number) => void
} {
  const windowWidth = useWindowWidth()
  const savedWidth = useAppStoreKey('rightSidebarWidth')
  const sideChatWidth = useSideChatPanelWidth()
  // `orca plugin shot --width` sizes the panel for one capture, so it may cover the left column.
  const captureWidth = usePluginViewCaptureStore((s) => s.panelWidth)
  const occupiedWidth = useAppStore(
    captureWidth === null ? selectRightSidebarOccupiedWidth : selectRightSidebarActivityBarWidth
  )
  // The left column is already in occupiedWidth; the side chat only adds the wider center minimum.
  const reservedWidth = showsSideChat ? sideChatReservedWidth(occupiedWidth, 0) : occupiedWidth
  const minWidth = showsSideChat ? SIDE_CHAT_PANEL_MIN_WIDTH : RIGHT_SIDEBAR_MIN_WIDTH
  return {
    maxWidth: computeMaxRightSidebarPanelWidth(windowWidth, reservedWidth, minWidth),
    renderedWidth: clampRightSidebarPanelWidth(
      captureWidth ?? (showsSideChat ? sideChatWidth : savedWidth),
      windowWidth,
      reservedWidth,
      minWidth
    ),
    minWidth,
    setWidth: showsSideChat ? setSideChatPanelWidth : appStoreActions.setRightSidebarWidth
  }
}
