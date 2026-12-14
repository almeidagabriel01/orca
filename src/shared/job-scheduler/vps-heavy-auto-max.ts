import type { HostId, SchedulerSettings } from './job-scheduler-types'
import { MB, type ParamValue } from './vps-heavy-param-types'

/**
 * Campos de concorrência que, com vps-heavy no host, moram no native.json (fonte única): mínimo, máximo
 * e reserva da VPS, e os limiares e intervalos do ajuste (um campo só, vale nos dois hosts).
 * Mínimo, máximo e reserva do Mac ficam nas configurações do painel.
 */
const PER_HOST = [
  ['minJobs', 'concurrencyFloor', 1],
  ['maxJobs', 'concurrencyCeiling', 1],
  ['reserveMB', 'memoryReserveBytes', MB]
] as const
const SHARED = [
  ['cpuLow', 'concurrencyCpuLow', 1],
  ['cpuHigh', 'concurrencyCpuHigh', 1],
  ['raiseS', 'concurrencyRaiseIntervalMs', 1000],
  ['lowerS', 'concurrencyLowerIntervalMs', 1000]
] as const

/** As chaves do native.json destes campos (o "Restaurar padrão" apaga todas). */
export const AUTO_MAX_PATHS: string[] = [...PER_HOST, ...SHARED].map(([path]) => path)

/** Os valores do native.json (na unidade do painel) ganham dos guardados; `reserveMB` vazio = reserva do painel. */
export function overlayAutoMax(
  settings: SchedulerSettings,
  values: Record<string, ParamValue>
): SchedulerSettings {
  const next = { ...settings }
  for (const [path, field, scale] of PER_HOST) {
    const value = values[path]
    if (typeof value === 'number') {
      next[field] = { ...settings[field], vps: value * scale }
    }
  }
  for (const [path, field, scale] of SHARED) {
    const value = values[path]
    if (typeof value === 'number') {
      next[field] = value * scale
    }
  }
  return next
}

/** O que gravar no native.json quando o painel muda estes campos; mudança só do Mac não grava nada. */
export function autoMaxPatchToParams(
  patch: Partial<SchedulerSettings>,
  shown: SchedulerSettings
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [path, field, scale] of PER_HOST) {
    const value: Record<HostId, number> | undefined = patch[field]
    if (value && value.vps !== shown[field].vps) {
      out[path] = value.vps / scale
    }
  }
  for (const [path, field, scale] of SHARED) {
    const value = patch[field]
    if (typeof value === 'number') {
      out[path] = value / scale
    }
  }
  return out
}
