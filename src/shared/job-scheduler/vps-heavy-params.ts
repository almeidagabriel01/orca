import type { SchedulerSettings } from './job-scheduler-types'
import type {
  ParamClass,
  ParamDef,
  ParamGroupId,
  ParamValue,
  ParamHost
} from './vps-heavy-param-types'
import { BRAKE_PARAMS } from './vps-heavy-brake-params'
import { LANES_PARAMS } from './vps-heavy-lanes-params'
import { ADMISSION_PARAMS } from './vps-heavy-admission-params'
import { HOSTS_PARAMS } from './vps-heavy-hosts-params'
import { LOGS_PARAMS } from './vps-heavy-logs-params'
import { REAL_MEM_PARAMS } from './vps-heavy-real-mem-params'
import { MAC_FREE_PARAMS } from './vps-heavy-mac-free-params'
import { REAP_PARAMS } from './vps-heavy-reap-params'
import { MEASURE_PARAMS } from './vps-heavy-measure-params'
import { SLOW_PARAMS } from './vps-heavy-slow-params'
import { DOCKER_FAST_PARAMS } from './vps-heavy-docker-fast-params'
export type {
  ParamClass,
  ParamDef,
  ParamGroupId,
  ParamValue,
  ParamHost,
  ParamType
} from './vps-heavy-param-types'
export const PARAM_GROUP_TITLES: Record<ParamGroupId, string> = {
  brake: 'Overload brake',
  stall: 'Hang detector',
  shortLane: 'Short lane',
  learning: 'Learned mixes',
  estimate: 'Estimates',
  admission: 'Admission and waiting',
  autoMax: 'Automatic maximum',
  outside: 'Load from outside the queue',
  mac: 'Mac',
  orca: 'Link to Orca',
  logs: 'Logs and history size',
  reap: 'Cleanup of stuck locks and processes'
}

export const VPS_HEAVY_PARAMS: ParamDef[] = [
  ...BRAKE_PARAMS,
  ...LANES_PARAMS,
  ...ADMISSION_PARAMS,
  ...HOSTS_PARAMS,
  ...LOGS_PARAMS,
  ...REAL_MEM_PARAMS,
  ...REAP_PARAMS,
  ...MEASURE_PARAMS,
  ...MAC_FREE_PARAMS,
  ...SLOW_PARAMS,
  ...DOCKER_FAST_PARAMS
]

export const PARAMS_BY_PATH: ReadonlyMap<string, ParamDef> = new Map(
  VPS_HEAVY_PARAMS.map((param) => [param.path, param])
)

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function validRegex(source: string): boolean {
  try {
    new RegExp(source, 'i')
    return true
  } catch {
    return false
  }
}

function isClass(v: unknown): v is ParamClass {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    typeof v[0] === 'string' &&
    validRegex(v[0]) &&
    isNum(v[1]) &&
    v[1] >= 0 &&
    isNum(v[2]) &&
    v[2] >= 0
  )
}

/** Valor do tipo certo (o mesmo que o script aceita), ou `undefined` se não serve. Números ficam como vieram. */
export function parseParamValue(def: ParamDef, raw: unknown): ParamValue | undefined {
  if (raw === null) {
    return def.nullable ? null : undefined
  }
  switch (def.type) {
    case 'number':
      return isNum(raw) ? raw : undefined
    case 'boolean':
      return typeof raw === 'boolean' ? raw : undefined
    case 'text':
      return typeof raw === 'string' && (!def.regex || validRegex(raw)) ? raw : undefined
    case 'list':
      return Array.isArray(raw) && raw.every((x) => typeof x === 'string')
        ? raw.filter((x): x is string => typeof x === 'string')
        : undefined
    case 'numbers':
      return Array.isArray(raw) && raw.every(isNum) ? raw.filter(isNum) : undefined
    case 'classes':
      return Array.isArray(raw) && raw.every(isClass) ? raw.filter(isClass) : undefined
  }
}

/** Para gravar: o mesmo que `parseParamValue`, com o número preso a min/max. */
export function coerceParamValue(def: ParamDef, raw: unknown): ParamValue | undefined {
  const value = parseParamValue(def, raw)
  if (typeof value === 'number') {
    return Math.min(def.max ?? Infinity, Math.max(def.min ?? -Infinity, value))
  }
  if (Array.isArray(value) && def.type === 'numbers') {
    return value.map((x) =>
      Math.min(def.max ?? Infinity, Math.max(def.min ?? -Infinity, Number(x)))
    )
  }
  return value
}

/** Padrão no host: `defFn` vale sobre `def`. */
export function paramDefault(def: ParamDef, host: ParamHost): ParamValue {
  return def.defFn ? def.defFn(host) : def.def
}

/** O que vale no host: o do native.json se tiver o tipo certo, senão o padrão. */
export function effectiveParams(native: unknown, host: ParamHost): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {}
  for (const def of VPS_HEAVY_PARAMS) {
    const [head, key] = def.path.includes('.') ? def.path.split('.') : [null, def.path]
    const scope: unknown = head === null ? native : readKey(native, head)
    const raw = readKey(scope, key)
    const value = raw === undefined ? undefined : parseParamValue(def, raw)
    out[def.path] = value === undefined ? paramDefault(def, host) : value
  }
  return out
}

function readKey(obj: unknown, key: string): unknown {
  return typeof obj === 'object' && obj !== null && !Array.isArray(obj)
    ? Reflect.get(obj, key)
    : undefined
}

/** `classes` no painel: uma linha por classe, "regex memória duração". */
export function classesToText(value: ParamClass[]): string {
  return value.map(([rx, mem, dur]) => `${rx} ${mem} ${dur}`).join('\n')
}

export function textToClasses(text: string): ParamClass[] | null {
  const out: ParamClass[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) {
      continue
    }
    const m = /^(.*\S)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*$/.exec(line.trim())
    if (!m) {
      return null
    }
    const row = [m[1], Number(m[2]), Number(m[3])]
    if (!isClass(row)) {
      return null
    }
    out.push(row)
  }
  return out
}

/** Campos do painel que a tabela espelha: o valor do native.json (na unidade do painel) ganha do guardado. */
export function overlayPanelSettings(
  settings: SchedulerSettings,
  values: Record<string, ParamValue>
): SchedulerSettings {
  const next: Record<string, unknown> = { ...settings }
  for (const def of VPS_HEAVY_PARAMS) {
    const value = values[def.path]
    if (def.panel && (typeof value === 'number' || typeof value === 'boolean')) {
      next[def.panel.field] = typeof value === 'number' ? value * (def.panel.scale ?? 1) : value
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: só campos de SchedulerSettings foram trocados, por valores do mesmo tipo.
  return next as SchedulerSettings
}

/** O que gravar em native.json quando o painel muda estes campos (na unidade do script). */
export function panelPatchToParams(
  patch: Partial<SchedulerSettings>
): Record<string, number | boolean> {
  const out: Record<string, number | boolean> = {}
  for (const def of VPS_HEAVY_PARAMS) {
    const value = def.panel ? patch[def.panel.field] : undefined
    if (def.panel && (typeof value === 'number' || typeof value === 'boolean')) {
      out[def.path] = typeof value === 'number' ? value / (def.panel.scale ?? 1) : value
    }
  }
  return out
}
