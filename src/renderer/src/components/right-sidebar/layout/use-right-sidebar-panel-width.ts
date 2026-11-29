import { useAppStore } from '@/store/index'
import { usePluginViewCaptureStore } from '@/store/plugins/capture/plugin-view-capture'
import { RIGHT_SIDEBAR_MIN_WIDTH } from './right-sidebar-width'
import {
  SIDE_CHAT_PANEL_MIN_WIDTH,
  sideChatReservedWidth,
  setSideChatPanelWidth,
  useSideChatPanelWidth
} from './side-chat-panel-width'

/** A chat needs more room than the file panels, so the side chat keeps its own width and minimum. */
export function useRightSidebarPanelWidth(showsSideChat: boolean, activityBarSideWidth: number) {
  const userWidth = useAppStore((s) => s.rightSidebarWidth)
  const setUserWidth = useAppStore((s) => s.setRightSidebarWidth)
  const sideChatWidth = useSideChatPanelWidth()
  // `orca plugin shot --width` sizes the panel for one capture without touching the saved width.
  const captureWidth = usePluginViewCaptureStore((s) => s.panelWidth)
  const leftSidebarWidth = useAppStore((s) => (s.sidebarOpen ? s.sidebarWidth : 0))
  return {
    width: captureWidth ?? (showsSideChat ? sideChatWidth : userWidth),
    setWidth: showsSideChat ? setSideChatPanelWidth : setUserWidth,
    minWidth: showsSideChat ? SIDE_CHAT_PANEL_MIN_WIDTH : RIGHT_SIDEBAR_MIN_WIDTH,
    reservedWidth: showsSideChat
      ? sideChatReservedWidth(activityBarSideWidth, leftSidebarWidth)
      : activityBarSideWidth
  }
}
