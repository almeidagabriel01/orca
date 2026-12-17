// computed.json: o que o script calculou para esta máquina. O app lê; não repete as fórmulas.
import { readFile } from 'node:fs/promises'
import path from 'node:path'

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {}

export type Computed = { values: Record<string, unknown>; slots: number | null }

export const readObject = (file: string): Promise<Record<string, unknown>> =>
  readFile(file, 'utf8')
    .then((text): Record<string, unknown> => record(JSON.parse(text)))
    .catch((): Record<string, unknown> => ({}))

/** Sem o arquivo (host sem o script, ou script antigo): nada calculado. */
export async function readComputed(dir: string): Promise<Computed> {
  const raw = await readObject(path.join(dir, 'computed.json'))
  const slots = typeof raw.slots === 'number' && raw.slots > 0 ? raw.slots : null
  return { values: raw, slots }
}

/** O native.json (escolha do dono) por cima do calculado. */
export async function readHostNative(dir: string): Promise<Record<string, unknown>> {
  const base = (await readComputed(dir)).values
  const native = await readObject(path.join(dir, 'native.json'))
  return {
    ...base,
    ...native,
    brake: { ...record(base.brake), ...record(native.brake) },
    tune: { ...record(base.tune), ...record(native.tune) }
  }
}

/** `vps-heavy slots`: o número do dono; automático é o que o script calculou (sem script, sem teto). */
export async function readSlotCeiling(dir: string): Promise<number> {
  const chosen = Number(await readFile(path.join(dir, 'max-jobs'), 'utf8').catch(() => ''))
  return chosen || ((await readComputed(dir)).slots ?? 999)
}
