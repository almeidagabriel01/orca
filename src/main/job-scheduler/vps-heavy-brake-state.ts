// brake-state.json: o estado do freio e da lentidão que o script grava; o Orca só lê.
import path from 'node:path'
import { readHostNative, readObject } from './vps-heavy-computed'

/** Chaves do `brake` em native.json que o Orca lê; padrões iguais aos do script (BRAKE_DEF). */
const BRAKE_READ_DEFAULTS = {
  stateMaxAgeS: 60,
  cpuPsiHigh: 80,
  memPsiLow: 3,
  ioPsiLow: 15,
  ioSomeHigh: 90,
  stallLatMs: 1500,
  freeMemOkMB: 2000,
  swapIoHigh: 300,
  swapPctMin: 25
}

export type BrakeReading = {
  over: boolean
  cpuOnly: boolean
  /** Freio por carga de fora da fila (o script deixa 1 job entrar se nada pesado roda). */
  outside: boolean
  /** Memória, IO, latência, swap, PSI de CPU alto ou jobs lentos; undefined = sem estado fresco. */
  pressure: boolean | undefined
  /** Quantas vezes o normal os jobs da VPS estão demorando (1 = normal). */
  slowFactor: number
}

/** Número em `obj[key]`, ou o padrão quando falta ou não é número. */
export function numberAt(obj: unknown, key: string, fallback: number): number {
  const value: unknown = typeof obj === 'object' && obj !== null ? Reflect.get(obj, key) : undefined
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/** Estado do freio que o script gravou; velho (passou de `brake.stateMaxAgeS`) não vale. */
export async function readBrake(dir: string, nowMs = Date.now()): Promise<BrakeReading> {
  const { brake } = await readHostNative(dir)
  const conf = (key: keyof typeof BRAKE_READ_DEFAULTS): number =>
    numberAt(brake, key, BRAKE_READ_DEFAULTS[key])
  const state = await readObject(path.join(dir, 'brake-state.json'))
  if (
    (typeof brake === 'object' && brake && 'enabled' in brake && brake.enabled === false) ||
    typeof state.ts !== 'number' ||
    nowMs - state.ts * 1000 >= conf('stateMaxAgeS') * 1000
  ) {
    return { over: false, cpuOnly: false, outside: false, pressure: undefined, slowFactor: 1 }
  }
  const over = state.enabled === true && state.over === true
  const { signals } = state
  const sig = (key: string, fallback = 0): number => numberAt(signals, key, fallback)
  const pressure =
    typeof signals === 'object' && signals !== null
      ? state.slow === true ||
        sig('cpu') >= conf('cpuPsiHigh') ||
        sig('mem') >= conf('memPsiLow') ||
        sig('memFull') >= conf('memPsiLow') / 2 ||
        sig('io') >= conf('ioPsiLow') ||
        sig('ioSome') >= conf('ioSomeHigh') / 2 ||
        sig('latMs') >= conf('stallLatMs') / 2 ||
        sig('availMB', Infinity) < conf('freeMemOkMB') ||
        // Como o script: swap só conta com o swap usado acima de `swapPctMin`.
        (sig('swapPct') >= conf('swapPctMin') ? sig('swapIO') : 0) >= conf('swapIoHigh') / 4
      : undefined
  return {
    over,
    cpuOnly: over && state.cpuOnly === true,
    outside: over && state.outside === true,
    pressure,
    slowFactor: Math.max(1, numberAt(state, 'slowFactor', 1))
  }
}

/**
 * Piso do freio para o Orca: null = não limita; 0 = só o que já roda (a fila causou); 1 = carga de fora,
 * entra até 1 job se nada pesado roda (o piso do script). Freio só de CPU não limita: o script decide
 * quem passa (o lease barrado lá não conta aqui).
 */
export async function readBrakeFloor(dir: string, nowMs = Date.now()): Promise<number | null> {
  const { over, cpuOnly, outside } = await readBrake(dir, nowMs)
  if (!over || cpuOnly) {
    return null
  }
  return outside ? 1 : 0
}

export async function readBrakeOver(dir: string, nowMs = Date.now()): Promise<boolean> {
  return (await readBrake(dir, nowMs)).over
}
