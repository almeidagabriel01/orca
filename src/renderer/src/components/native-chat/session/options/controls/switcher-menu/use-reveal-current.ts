import { useEffect, useRef, type RefObject } from 'react'

/** Scrolls what the element has selected into its view when it opens, and when that or its list changes. */
export function useRevealCurrent(
  current: string | undefined,
  count: number
): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // After the popover has its size, which it takes only once placed.
    const frame = requestAnimationFrame(() => {
      const scroller = ref.current
      if (
        scroller &&
        (scroller.scrollHeight > scroller.clientHeight ||
          scroller.scrollWidth > scroller.clientWidth)
      ) {
        scroller
          .querySelector('[data-switcher-current]')
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [current, count])
  return ref
}
