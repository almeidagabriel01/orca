import { useCallback, useEffect } from 'react'
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native'
import type { useMobileNativeChatTailFollow } from './use-mobile-native-chat-tail-follow'

/** The list's scroll: older pages near the top, and the tail while a cloud session is brought in. */
export function useMobileNativeChatListScroll(
  paging: {
    tail: ReturnType<typeof useMobileNativeChatTailFollow>
    hasMore: boolean | undefined
    olderPages: string
    onLoadEarlier: (() => void) | undefined
  },
  bringing: boolean
) {
  const { hasMore, olderPages, onLoadEarlier } = paging
  const { jumpToTail, recordScrollMetrics, scrollMayLoadEarlier } = paging.tail
  useEffect(() => {
    if (bringing) {
      jumpToTail()
    }
  }, [bringing, jumpToTail])
  const loadEarlier = useCallback(() => onLoadEarlier?.(), [onLoadEarlier])
  const loadEarlierNearTop = hasMore && olderPages === 'idle' ? loadEarlier : undefined
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset } = e.nativeEvent
      recordScrollMetrics(e.nativeEvent)
      if (contentOffset.y < 60 && scrollMayLoadEarlier()) {
        loadEarlierNearTop?.()
      }
    },
    [loadEarlierNearTop, scrollMayLoadEarlier, recordScrollMetrics]
  )
  return { loadEarlier, loadEarlierNearTop, onScroll }
}
