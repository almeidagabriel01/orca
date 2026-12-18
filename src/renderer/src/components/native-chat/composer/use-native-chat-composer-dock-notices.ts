import { useLayoutEffect, type RefObject } from 'react'

/** Tells the composer's dock sibling whether the composer is showing notices. */
export function useNativeChatComposerDockNotices(
  root: RefObject<HTMLDivElement | null>,
  hasNotices: boolean
): void {
  useLayoutEffect(() => {
    const sibling = root.current?.parentElement
    if (sibling?.hasAttribute('data-native-chat-composer-dock-sibling')) {
      sibling.toggleAttribute('data-composer-has-notices', hasNotices)
    }
  }, [root, hasNotices])
}
