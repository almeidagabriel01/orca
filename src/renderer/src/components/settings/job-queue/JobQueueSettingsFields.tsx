import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { SettingsRow } from '../form-controls/SettingsFormControls'

/** Editable multiline list, one entry per line; commits on blur when valid. */
export function LinesRow({
  label,
  description,
  value,
  onCommit,
  validate,
  placeholder
}: {
  label: string
  description: string
  value: string
  onCommit: (text: string) => void
  validate?: (text: string) => string | null
  placeholder?: string
}): React.JSX.Element {
  const [draft, setDraft] = useState<{ base: string; text: string }>({
    base: value,
    text: value
  })
  if (draft.base !== value) {
    setDraft({ base: value, text: value })
  }
  const error = validate?.(draft.text) ?? null
  return (
    <SettingsRow
      label={label}
      description={description}
      alignTop
      control={
        <div className="w-72 max-w-full space-y-1">
          <Textarea
            value={draft.text}
            rows={4}
            placeholder={placeholder}
            aria-invalid={error ? true : undefined}
            className="font-mono text-xs"
            onChange={(event) => setDraft({ base: draft.base, text: event.target.value })}
            onBlur={() => !error && draft.text !== value && onCommit(draft.text)}
          />
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
        </div>
      }
    />
  )
}

/** Single-line text setting; commits on blur and falls back to placeholder when blank. */
export function TextRow({
  label,
  description,
  value,
  placeholder,
  onCommit
}: {
  label: string
  description: string
  value: string
  placeholder: string
  onCommit: (next: string) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState<{ base: string; text: string }>({
    base: value,
    text: value
  })
  if (draft.base !== value) {
    setDraft({ base: value, text: value })
  }
  return (
    <SettingsRow
      label={label}
      description={description}
      control={
        <Input
          value={draft.text}
          placeholder={placeholder}
          className="w-72 max-w-full font-mono text-xs"
          onChange={(event) => setDraft({ base: draft.base, text: event.target.value })}
          onBlur={() => {
            const next = draft.text.trim() || placeholder
            setDraft({ base: value, text: next })
            if (next !== value) {
              onCommit(next)
            }
          }}
        />
      }
    />
  )
}
