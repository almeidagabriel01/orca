import type { ReactNode, Ref } from 'react'
import { X } from 'lucide-react'
import { Command, CommandInput } from '@/components/ui/command'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { handleSwitcherLineKey, handleSwitcherMenuKey } from './switcher-menu-keys'

/** The popover's surface under the menu; the dark lift keeps it off the composer. */
export const SWITCHER_MENU_SURFACE_CLASS =
  'w-auto max-w-(--radix-popover-content-available-width) rounded-xl dark:bg-[color-mix(in_srgb,var(--foreground)_6%,var(--popover))]'

// Two panels where they fit, else one column: nothing in between lines up.
const PANELS_WIDTH =
  'w-[clamp(20.375rem,calc((var(--radix-popover-content-available-width)-36.25rem)*999),36.25rem)]'

/** The search over agents and accounts on the left, and models on the right. */
export function SwitcherMenuFrame({
  query,
  searching,
  onQueryChange,
  inputRef,
  searchTrailing,
  agents,
  children,
  footer,
  onClose
}: {
  query: string
  /** The results stand in for both panels. */
  searching: boolean
  onQueryChange: (query: string) => void
  inputRef?: Ref<HTMLInputElement>
  searchTrailing?: ReactNode
  agents: ReactNode
  /** The models, or the results while searching; null leaves the accounts alone in one column. */
  children: ReactNode
  footer?: ReactNode
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const label = t(
    'components.native-chat.switcherMenu.search',
    'Search models, accounts and agents'
  )
  return (
    <Command
      surface="inline"
      shouldFilter={false}
      label={label}
      data-chat-switcher-menu=""
      className={cn(
        '@container h-auto max-h-[min(32rem,var(--radix-popover-content-available-height))] max-w-full rounded-none [--text-sm--line-height:calc(20/13)] [--text-sm:0.8125rem]',
        searching ? 'w-[25rem]' : children ? PANELS_WIDTH : 'w-[20.375rem]'
      )}
      onKeyDownCapture={(event) => handleSwitcherLineKey(event, { searching, onClose })}
      onKeyDown={(event) => handleSwitcherMenuKey(event, { searching, onClose })}
    >
      <CommandInput
        ref={inputRef}
        variant="switcher"
        aria-label={label}
        placeholder={label}
        value={query}
        onValueChange={onQueryChange}
        wrapperClassName="h-10 px-3.5"
        trailing={
          query ? (
            <button
              type="button"
              aria-label={t('agentPicker.clearSearch', 'Clear search')}
              tabIndex={-1}
              // Keep focus, and typing, in the search.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onQueryChange('')}
              className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-foreground/6 hover:text-foreground"
            >
              <X className="size-3" aria-hidden />
            </button>
          ) : (
            searchTrailing
          )
        }
      />
      <div
        className={cn(
          'scrollbar-sleek flex min-h-0 flex-1 flex-col overflow-y-auto',
          searching
            ? 'min-h-52'
            : '@lg:min-h-[min(20.375rem,calc(var(--radix-popover-content-available-height)-5rem))] @lg:flex-row @lg:overflow-hidden'
        )}
      >
        {searching ? null : agents}
        {children}
      </div>
      {footer}
    </Command>
  )
}
