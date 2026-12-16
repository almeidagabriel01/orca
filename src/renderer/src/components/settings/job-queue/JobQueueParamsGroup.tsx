import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import {
  classesToText,
  PARAM_GROUP_TITLES,
  textToClasses,
  validRegex,
  VPS_HEAVY_PARAMS,
  type ParamClass,
  type ParamDef,
  type ParamGroupId,
  type ParamValue
} from '../../../../../shared/job-scheduler/vps-heavy-params'
import { NumberField, SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { LinesRow, TextRow } from './JobQueueSettingsFields'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useQueueParams, type QueueParams } from './use-queue-params'

// Lista literal e nome próprio: o extrator de traduções resolve `${id}` por ela.
const PARAM_GROUP_ORDER: ParamGroupId[] = [
  'brake',
  'stall',
  'shortLane',
  'learning',
  'estimate',
  'admission',
  'autoMax',
  'outside',
  'mac',
  'orca',
  'logs',
  'reap'
]
// Os calculados pelo hardware entram aqui mesmo com controle próprio: é onde o campo vazio volta ao automático.
const shown = (def: ParamDef): boolean => (!def.panel || def.hw === true) && !def.own
const asLines = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

/** Uma linha da tabela, com o controle certo para o tipo. */
function ParamRow({
  def,
  value,
  fallback,
  onSet
}: {
  def: ParamDef
  value: ParamValue
  /** Valor mostrado quando o parâmetro aceita vazio (`null`). */
  fallback?: number
  onSet: (path: string, value: ParamValue) => void
}): React.JSX.Element {
  const t = useTranslate()
  const label = t(`jobQueue.params.${def.path}.label`, def.label)
  const base = t(`jobQueue.params.${def.path}.description`, def.description)
  const standard = def.def
  const description = def.hw
    ? `${base} ${t('jobQueue.params.automatic', 'Empty = automatic, calculated from this machine.')}`
    : (def.type === 'number' || def.type === 'boolean') && standard !== null
      ? `${base} ${t('jobQueue.params.default', 'Default: {{value0}}.', {
          value0: def.defFn
            ? t('jobQueue.params.defaultHost', 'depends on the host')
            : typeof standard === 'boolean'
              ? standard
                ? t('jobQueue.params.enabled', 'on')
                : t('jobQueue.params.disabled', 'off')
              : String(standard)
        })}`
      : base
  if (def.type === 'number') {
    const integer = Number.isInteger(def.def ?? 0) && Number.isInteger(def.step ?? 1)
    return (
      <NumberField
        label={label}
        description={description}
        value={typeof value === 'number' ? value : undefined}
        min={def.min ?? 0}
        max={def.max}
        step={def.step ?? 1}
        integer={integer}
        suffix={def.unit}
        placeholder={fallback === undefined ? undefined : String(fallback)}
        onClear={def.nullable || def.hw ? () => onSet(def.path, null) : undefined}
        onChange={(v) => onSet(def.path, v)}
      />
    )
  }
  if (def.type === 'boolean') {
    return (
      <SettingsSwitchRow
        label={label}
        description={description}
        checked={value === true}
        onChange={() => onSet(def.path, value !== true)}
      />
    )
  }
  if (def.type === 'text') {
    return (
      <TextRow
        label={label}
        description={description}
        value={typeof value === 'string' ? value : ''}
        preserveText
        placeholder={String(standard ?? '')}
        validate={
          def.regex
            ? (text) =>
                validRegex(text) ? null : t('jobQueue.params.invalidRegex', 'Invalid pattern')
            : undefined
        }
        onCommit={(text) => onSet(def.path, text)}
      />
    )
  }
  if (def.type === 'classes') {
    const rows = Array.isArray(value) ? value.filter((v): v is ParamClass => Array.isArray(v)) : []
    return (
      <LinesRow
        label={label}
        description={description}
        value={classesToText(rows)}
        validate={(text) =>
          textToClasses(text) === null
            ? t('jobQueue.params.invalidClasses', 'Each line: regex, memory in MB, duration in s')
            : null
        }
        onCommit={(text) => {
          const parsed = textToClasses(text)
          if (parsed) {
            onSet(def.path, parsed)
          }
        }}
      />
    )
  }
  if (def.type === 'numbers') {
    const numbers = Array.isArray(value) ? value.map(Number) : []
    return (
      <TextRow
        label={label}
        description={description}
        value={numbers.join(', ')}
        preserveText
        placeholder={Array.isArray(standard) ? standard.join(', ') : ''}
        validate={(text) =>
          text.split(/[,\s]+/).every((part) => part === '' || Number.isInteger(Number(part)))
            ? null
            : t('jobQueue.params.invalidNumbers', 'Numbers separated by commas')
        }
        onCommit={(text) =>
          onSet(
            def.path,
            text
              .split(/[,\s]+/)
              .filter(Boolean)
              .map(Number)
          )
        }
      />
    )
  }
  return (
    <LinesRow
      label={label}
      description={description}
      value={Array.isArray(value) ? value.join('\n') : ''}
      onCommit={(text) => onSet(def.path, asLines(text))}
    />
  )
}

/** Todos os parâmetros do vps-heavy, por grupo recolhível: o que vale no host e o padrão ao lado. */
export function JobQueueParamsGroup({
  params,
  memoryReserveMB,
  defaultOpen = false,
  hostName,
  openGroups
}: {
  params: QueueParams
  /** Reserva de memória do painel: vale quando `reserveMB` está vazio. */
  hostName?: string
  memoryReserveMB?: number
  defaultOpen?: boolean
  openGroups?: ParamGroupId[]
}): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(defaultOpen)
  const [groups, setGroups] = useState<ParamGroupId[]>(openGroups ?? [])
  const { values, set } = params
  if (!values) {
    return null
  }
  const onSet = (path: string, value: ParamValue): void => set({ [path]: value })
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <div className="space-y-2" data-job-queue-params>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 rounded-md py-1 text-left text-sm font-medium text-foreground hover:text-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Chevron className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span>
          {t('jobQueue.params.title', 'All queue parameters')}
          {hostName ? ` · ${hostName}` : ''}
        </span>
      </button>
      <p className="text-xs text-muted-foreground">
        {t(
          'jobQueue.params.description',
          'Every vps-heavy setting of this host, stored in native.json. A change applies at once. An unset value shows its default.'
        )}
      </p>
      {open
        ? PARAM_GROUP_ORDER.map((id) => {
            const defs = VPS_HEAVY_PARAMS.filter(
              (def) =>
                def.group === id &&
                (hostName !== undefined || shown(def)) &&
                Object.hasOwn(values, def.path)
            )
            if (defs.length === 0) {
              return null
            }
            const isOpen = groups.includes(id)
            const GroupChevron = isOpen ? ChevronDown : ChevronRight
            return (
              <div key={id} className="space-y-2" data-job-queue-params-group={id}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() =>
                    setGroups((list) => (isOpen ? list.filter((g) => g !== id) : [...list, id]))
                  }
                  className="flex w-full items-center gap-1.5 rounded-md py-1 text-left text-sm font-medium text-foreground hover:text-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <GroupChevron className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span>{t(`jobQueue.paramGroups.${id}`, PARAM_GROUP_TITLES[id])}</span>
                  <span className="rounded-sm border border-border px-1.5 text-2xs font-normal text-muted-foreground">
                    {defs.length}
                  </span>
                </button>
                {isOpen ? (
                  <SettingsGroup>
                    {defs.map((def) => (
                      <ParamRow
                        key={def.path}
                        def={def}
                        value={values[def.path]}
                        fallback={def.path === 'reserveMB' ? memoryReserveMB : undefined}
                        onSet={onSet}
                      />
                    ))}
                  </SettingsGroup>
                ) : null}
              </div>
            )
          })
        : null}
    </div>
  )
}

function RemoteParams({ id, name }: { id: string; name: string }): React.JSX.Element {
  const params = useQueueParams(undefined, id)
  return <JobQueueParamsGroup params={params} hostName={name} />
}

export function RemoteQueueParams(): React.JSX.Element {
  const environments = useAppStoreKey('runtimeEnvironments')
  return (
    <>
      {environments.map(({ id, name }) => (
        <RemoteParams key={id} id={id} name={name} />
      ))}
    </>
  )
}
