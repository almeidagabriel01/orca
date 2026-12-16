import type { SchedulerSettings } from './job-scheduler-types'

export type ParamType = 'number' | 'boolean' | 'text' | 'list' | 'numbers' | 'classes'

/** Lista de [regex, memória em MB, duração em s]; é o `tune.classes` do script. */
export type ParamClass = [string, number, number]
export type ParamValue = number | boolean | string | string[] | number[] | ParamClass[] | null

export type ParamGroupId =
  | 'brake'
  | 'stall'
  | 'shortLane'
  | 'learning'
  | 'estimate'
  | 'admission'
  | 'autoMax'
  | 'outside'
  | 'mac'
  | 'orca'
  | 'logs'
  | 'reap'

export type ParamHost = { platform: string; cpus: number }

export type ParamDef = {
  /** Caminho no native.json: `brake.sustainS`, `tune.headS` ou a chave de topo (`autoMax`). */
  path: string
  type: ParamType
  /** Padrão do script (Linux). Só literal: o teste compara com o texto do script. */
  def: ParamValue
  /** Padrão que depende do host (Mac, número de núcleos); vale sobre `def`. */
  defFn?: (host: ParamHost) => ParamValue
  group: ParamGroupId
  label: string
  description: string
  min?: number
  max?: number
  step?: number
  unit?: string
  /** Texto que é regex: tem de compilar antes de ir ao script. */
  regex?: boolean
  /** Aceita `null` (apaga a chave e volta ao padrão do Orca). */
  nullable?: boolean
  /** Campo do painel que já tem controle próprio e é espelhado aqui. `scale` = unidades do painel por unidade do arquivo. */
  panel?: { field: keyof SchedulerSettings; scale?: number }
  /** Tem controle próprio fora do grupo genérico (sem espelho). */
  own?: boolean
  /** O padrão vem do hardware (computed.json do script); `def` é o da máquina de referência. */
  hw?: boolean
}

type Extra = Pick<
  ParamDef,
  'min' | 'max' | 'step' | 'unit' | 'regex' | 'nullable' | 'panel' | 'own' | 'defFn' | 'hw'
>
type Row = (
  path: string,
  def: ParamValue,
  group: ParamGroupId,
  label: string,
  description: string,
  extra?: Extra
) => ParamDef
const row =
  (type: ParamType): Row =>
  (path, def, group, label, description, extra = {}) => ({
    path,
    type,
    def,
    group,
    label,
    description,
    ...extra
  })
export const num = row('number')
export const bool = row('boolean')
export const text = row('text')
export const list = row('list')
export const nums = row('numbers')
export const classes = row('classes')

export const panel = (field: keyof SchedulerSettings, scale?: number): Extra => ({
  panel: { field, scale }
})
export const MB = 1024 ** 2
