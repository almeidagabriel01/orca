import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { NativeChatSessionOptionWriteGroup } from '../NativeChatSessionOptionWriteGroup'
import { SWITCHER_ROW_CLASS } from './SwitcherAccountRow'
import { useRevealCurrent } from './use-reveal-current'

export type SwitcherModel = { id: string; label: string; detail?: string }

/** The open agent's models. The one in use is a card that holds its effort and speed. */
export function SwitcherModelsPanel({
  models,
  current,
  options,
  disabled,
  busy,
  status,
  onPick
}: {
  models: readonly SwitcherModel[]
  /** Absent while another agent is only looked at. */
  current: string | undefined
  options: ReactNode
  disabled?: boolean
  busy?: boolean
  /** Why the list is short or missing, over it. */
  status?: ReactNode
  /** `close` when Enter picked it. */
  onPick: (id: string, close: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const listed = models.some((model) => model.id === current)
  const panel = useRevealCurrent(current, models.length)
  return (
    <div
      ref={panel}
      data-switcher-panel="models"
      className="scrollbar-sleek min-w-0 flex-1 shrink-0 p-1.5 @lg:overflow-y-auto"
    >
      {status}
      <NativeChatSessionOptionWriteGroup busy={Boolean(busy)}>
        <div
          role="radiogroup"
          aria-label={t('components.native-chat.composer.model', 'Model')}
          aria-busy={busy || undefined}
        >
          {!listed && options ? (
            <div className={CARD_CLASS}>
              <div className="flex h-7 items-center px-1 pb-1 text-sm font-medium">
                {t('agentPicker.effortDefault', 'Default')}
              </div>
              {options}
            </div>
          ) : null}
          {models.map((model, index) => {
            const checked = model.id === current
            return (
              <div
                key={model.id}
                data-switcher-current={checked || undefined}
                className={checked ? CARD_CLASS : undefined}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  aria-disabled={disabled || undefined}
                  data-switcher-row="model"
                  tabIndex={checked || (!listed && index === 0) ? 0 : -1}
                  title={[model.label, model.detail].filter(Boolean).join(' ')}
                  className={cn(
                    SWITCHER_ROW_CLASS,
                    'flex w-full items-baseline gap-2',
                    checked
                      ? cn('rounded-md px-1 pt-0.5 font-medium', options ? 'pb-1.5' : 'pb-0.5')
                      : 'px-3 py-[calc(var(--spacing)*2.25)] @max-lg:py-1.5',
                    disabled ? 'cursor-default text-muted-foreground' : 'cursor-pointer',
                    !disabled && !checked && 'hover:bg-foreground/6'
                  )}
                  // Keep focus, and typing, in the search.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => !disabled && onPick(model.id, false)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !disabled) {
                      event.preventDefault()
                      onPick(model.id, true)
                    }
                  }}
                >
                  <span className="min-w-0 truncate">{model.label}</span>
                  {model.detail ? (
                    <span className="min-w-0 shrink-[0.2] truncate text-xs font-normal text-muted-foreground">
                      {model.detail}
                    </span>
                  ) : null}
                  {checked ? (
                    <Check className="ml-auto size-3.5 shrink-0 self-center" aria-hidden />
                  ) : null}
                </button>
                {checked ? options : null}
              </div>
            )
          })}
        </div>
      </NativeChatSessionOptionWriteGroup>
    </div>
  )
}

const CARD_CLASS = 'mb-1 rounded-lg border border-foreground/16 p-1.75 shadow-xs'
