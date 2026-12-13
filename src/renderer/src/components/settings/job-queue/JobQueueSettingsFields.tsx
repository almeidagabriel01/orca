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
            variant="code"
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
  preserveText = false,
  onCommit,
  validate
}: {
  label: string
  description: string
  value: string
  placeholder: string
  preserveText?: boolean
  onCommit: (next: string) => void
  /** Mensagem de erro: com ela o valor não é gravado. */
  validate?: (text: string) => string | null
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
      control={
        <div className="w-72 max-w-full space-y-1">
          <Input
            value={draft.text}
            placeholder={placeholder}
            variant="code"
            aria-invalid={error ? true : undefined}
            onChange={(event) => setDraft({ base: draft.base, text: event.target.value })}
            onBlur={() => {
              if (error) {
                return
              }
              const next = preserveText ? draft.text : draft.text.trim() || placeholder
              setDraft({ base: value, text: next })
              if (next !== value) {
                onCommit(next)
              }
            }}
          />
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
        </div>
      }
    />
  )
}
