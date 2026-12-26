import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { nativeChatSessionOptionDisabledReason } from '../../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import {
  nativeChatSessionChoiceLabel,
  nativeChatSessionChoiceShortLabel,
  nativeChatSessionOptionLabel
} from '../../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { speedButtonTiers } from '../../../../../../../../shared/native-chat/input/session-options/native-chat-session-speed-tiers'
import {
  isReadOnlySessionOptionValue,
  type SessionOptionDescriptor,
  type SessionOptionValue
} from '../../../../../../../../shared/native-chat/input/native-chat-session-options'
import { NativeChatEffortControl } from '../NativeChatEffortControl'
import { isEffortLevels, OptionRow } from '../NativeChatSessionOptionRows'
import { NativeChatSessionOptionWriteGroup } from '../NativeChatSessionOptionWriteGroup'
import { effortSliderLevels, ULTRACODE_EFFORT } from '../native-chat-effort-levels'
import { sayNativeChatSessionOptionTranslated as say } from '../native-chat-session-option-labels-text'

type SwitcherModelOptionsProps = {
  options: readonly SessionOptionDescriptor[]
  pendingIds: ReadonlySet<string>
  onSet: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void
  onAction?: (descriptor: SessionOptionDescriptor) => void
}

const isChip = (row: SessionOptionDescriptor): boolean =>
  !row.action &&
  ((row.kind.type === 'boolean' && row.id === 'fastMode') || speedButtonTiers(row) !== null)

const hasUltracode = (row: SessionOptionDescriptor): boolean =>
  row.kind.type === 'select' && row.kind.choices.some(({ value }) => value === ULTRACODE_EFFORT)

/** The chosen model's own options: its effort levels, then Fast and the like under them. */
export function SwitcherModelOptions({
  options,
  pendingIds,
  onSet,
  onAction
}: SwitcherModelOptionsProps): React.JSX.Element | null {
  const efforts = options.filter(isEffortLevels)
  const chips = options.filter(isChip)
  const rest = options.filter((row) => !isEffortLevels(row) && !isChip(row))
  const ultracode = efforts.filter(hasUltracode)
  const reasons = new Set(
    options.map((row) =>
      row.settable ? null : nativeChatSessionOptionDisabledReason(row.disabledReason, say)
    )
  )
  const option = (row: SessionOptionDescriptor) => (
    <NativeChatSessionOptionWriteGroup key={row.id} busy={pendingIds.has(row.id)}>
      <div data-option-id={row.id}>
        <OptionRow
          descriptor={row}
          layout={isChip(row) ? 'inline' : 'settings'}
          gone={false}
          onSet={(value) => onSet(row, value)}
          onAction={() => onAction?.(row)}
        />
      </div>
    </NativeChatSessionOptionWriteGroup>
  )
  if (options.length === 0) {
    return null
  }
  return (
    <div className="flex flex-col gap-1.5">
      {efforts.map((row) => (
        <EffortSegments
          key={row.id}
          descriptor={row}
          busy={pendingIds.has(row.id)}
          onSet={(value) => onSet(row, value)}
        />
      ))}
      {chips.length + ultracode.length > 0 ? (
        <div data-switcher-line="" className="flex flex-wrap gap-1.5">
          {ultracode.map((row) => (
            <NativeChatEffortControl
              key={row.id}
              descriptor={row}
              gone={false}
              busy={pendingIds.has(row.id)}
              reason={null}
              part="ultracode"
              onSet={(value) => onSet(row, value)}
            />
          ))}
          {chips.map(option)}
        </div>
      ) : null}
      {rest.map((row) => (
        <div key={row.id} data-switcher-line="" className="px-1">
          {option(row)}
        </div>
      ))}
      {[...reasons].map((reason) =>
        reason ? (
          <p key={reason} className="px-1 text-xs text-muted-foreground">
            {reason}
          </p>
        ) : null
      )}
    </div>
  )
}

/** Every level the model has, on one track; levels that don't fit wrap to a second line. */
function EffortSegments({
  descriptor,
  busy,
  onSet
}: {
  descriptor: SessionOptionDescriptor
  busy: boolean
  onSet: (value: string) => void
}): React.JSX.Element | null {
  const { kind } = descriptor
  const { stops } = effortSliderLevels(kind.type === 'select' ? kind.choices : [])
  if (kind.type !== 'select' || stops.length === 0) {
    return null
  }
  const current = descriptor.valueSource === 'unknown' ? undefined : kind.currentValue
  return (
    <NativeChatSessionOptionWriteGroup busy={busy}>
      <div data-option-id={descriptor.id} data-switcher-line="">
        <ToggleGroup
          type="single"
          variant="segmented"
          size="xs"
          spacing={0.5}
          role="radiogroup"
          // Up and Down leave the levels for the models around them.
          orientation="horizontal"
          aria-label={nativeChatSessionOptionLabel(descriptor, say)}
          value={current ?? ''}
          disabled={!descriptor.settable || isReadOnlySessionOptionValue(descriptor)}
          onValueChange={(value) => !busy && value && onSet(value)}
          className="w-full flex-wrap bg-foreground/7 p-0.5"
        >
          {stops.map((choice) => {
            const name = nativeChatSessionChoiceLabel(choice, say, descriptor.id)
            return (
              <ToggleGroupItem
                key={choice.value}
                value={choice.value}
                aria-label={name}
                title={[name, choice.description].filter(Boolean).join('\n')}
                className="h-5 grow basis-8 rounded-sm font-normal data-[size=xs]:px-0.5 data-[state=on]:bg-panel-surface data-[state=on]:font-medium data-[state=on]:shadow-sm dark:data-[state=on]:bg-foreground/20"
              >
                {nativeChatSessionChoiceShortLabel(choice, say, descriptor.id)}
              </ToggleGroupItem>
            )
          })}
        </ToggleGroup>
      </div>
    </NativeChatSessionOptionWriteGroup>
  )
}
