import type { KeyboardEvent } from 'react'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'

// A row is one button; a line holds several side by side (effort levels, Fast, the agent strip).
const STOP = '[data-switcher-row], [data-switcher-line]'
const PANEL = '[data-switcher-panel]'

const visible = (element: Element): boolean => element.getClientRects().length > 0
const all = (root: Element, selector: string): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(selector)].filter(visible)

/** Stops the arrows can land on: a line whose every control is off is passed over. */
const stopsIn = (panel: Element): HTMLElement[] =>
  all(panel, STOP).filter(
    (stop) => stop.matches('button') || stop.querySelector('button:not(:disabled)')
  )

function focusStop(stop: HTMLElement | undefined): void {
  const target = stop?.matches('[data-switcher-line]')
    ? (stop.querySelector<HTMLElement>('[data-switcher-current]') ??
      stop.querySelector<HTMLElement>(
        '[aria-checked="true"]:not(:disabled), [aria-pressed="true"]:not(:disabled)'
      ) ??
      stop.querySelector<HTMLElement>('button:not(:disabled)'))
    : stop
  target?.focus()
}

/** Enters a panel on what it has selected. */
function focusPanel(panel: HTMLElement | undefined): void {
  if (panel) {
    const rows = stopsIn(panel)
    focusStop(
      rows.find((row) => row.matches('[aria-checked="true"]')) ??
        rows.find((row) => row.matches('[aria-pressed="true"]')) ??
        rows.find((row) => row.matches('[aria-expanded="true"]')) ??
        rows[0]
    )
  }
}

/** Takes the arrows on a line before its controls do: they would open a list or loop in the levels. */
export function handleSwitcherLineKey(
  event: KeyboardEvent<HTMLElement>,
  menu: { searching: boolean; onClose: () => void }
): void {
  const { target, key } = event
  if (
    key.startsWith('Arrow') &&
    target instanceof HTMLElement &&
    target.matches('[data-switcher-line] button')
  ) {
    handleSwitcherMenuKey(event, menu)
  }
}

/** Arrows, Enter and typing across the menu's two panels. The search's own results are cmdk's. */
export function handleSwitcherMenuKey(
  event: KeyboardEvent<HTMLElement>,
  { searching, onClose }: { searching: boolean; onClose: () => void }
): void {
  const { target, key } = event
  if (
    event.defaultPrevented ||
    isImeOwnedKeyboardEvent(event) ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    !(target instanceof HTMLElement) ||
    !event.currentTarget.contains(target)
  ) {
    return
  }
  const menu = event.currentTarget
  const search = menu.querySelector<HTMLElement>('[cmdk-input]')
  const panels = all(menu, PANEL)
  const take = (move: () => void): void => {
    event.preventDefault()
    move()
  }
  if (target === search) {
    if (searching) {
      return
    }
    if (key === 'Enter') {
      take(onClose)
    } else if (key === 'ArrowDown' || key === 'ArrowLeft') {
      take(() => focusPanel(panels[0]))
    } else if (key === 'ArrowRight') {
      take(() => focusPanel(panels.at(-1)))
    }
    return
  }
  // cmdk takes Enter for its highlighted result, so a focused button is pressed here.
  if (key === 'Enter') {
    take(() => target.click())
    return
  }
  // The letter lands in the search it moves to.
  if (key.length === 1 && key !== ' ') {
    search?.focus({ preventScroll: true })
    return
  }
  const panel = target.closest<HTMLElement>(PANEL)
  if (!panel) {
    return
  }
  const at = panels.indexOf(panel)
  const stops = stopsIn(panel)
  const index = stops.findIndex((stop) => stop.contains(target))
  const other = panels[at === 0 ? 1 : 0]
  const stacked = Boolean(
    other && panels[0].getBoundingClientRect().bottom <= panels[1].getBoundingClientRect().top + 1
  )
  switch (key) {
    case 'ArrowDown':
      return take(() =>
        focusStop(stops[index + 1] ?? (stacked && at === 0 ? stopsIn(other)[0] : undefined))
      )
    case 'ArrowUp':
      return take(() => {
        const previous =
          stops[index - 1] ?? (stacked && at === 1 ? stopsIn(other).at(-1) : undefined)
        if (previous) {
          focusStop(previous)
        } else {
          search?.focus({ preventScroll: true })
        }
      })
    case 'Home':
      return take(() => focusStop(stops[0]))
    case 'End':
      return take(() => focusStop(stops.at(-1)))
    case 'ArrowLeft':
    case 'ArrowRight': {
      const right = key === 'ArrowRight'
      const line = target.closest('[data-switcher-line]')
      const beside = line ? all(line, 'button:not(:disabled)') : []
      const next = beside[beside.indexOf(target) + (right ? 1 : -1)]
      return take(() => {
        if (next) {
          next.focus()
        } else if (right && target.matches('[aria-expanded="false"]')) {
          target.click()
        } else if (right === (at === 0)) {
          focusPanel(other)
        }
      })
    }
  }
}
