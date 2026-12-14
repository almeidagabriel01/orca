import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_SCHEDULER_SETTINGS,
  type SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import {
  classesToText,
  coerceParamValue,
  effectiveParams,
  overlayPanelSettings,
  panelPatchToParams,
  paramDefault,
  PARAMS_BY_PATH,
  textToClasses,
  VPS_HEAVY_PARAMS,
  type ParamClass,
  type ParamDef,
  type ParamValue
} from '../../shared/job-scheduler/vps-heavy-params'
import {
  AUTO_MAX_PATHS,
  autoMaxPatchToParams,
  overlayAutoMax
} from '../../shared/job-scheduler/vps-heavy-auto-max'
import { DEFAULT_LEASE_TUNING } from './lease-tuning'
import { mirrorBrakeSettings, patchNative, planInputs, readParams } from './vps-heavy-config'

const dirs: string[] = []
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'vhp-'))
  dirs.push(dir)
  return dir
}
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

const SCRIPT = fileURLToPath(
  new URL('../../../config/scripts/vps-heavy/vps-heavy', import.meta.url)
)
const UNKNOWN = Symbol('unknown')
type Literal = number | boolean | string | null | Literal[] | typeof UNKNOWN

/** Lê o literal Python de um bloco `{ "chave": valor, ... }` (uma linha ou várias, com comentários). */
function parseDictBlock(src: string, open: number): Map<string, Literal> {
  let i = open + 1
  const out = new Map<string, Literal>()
  const skip = (): void => {
    for (;;) {
      if (/\s/.test(src[i] ?? '')) {
        i++
      } else if (src[i] === '#') {
        while (i < src.length && src[i] !== '\n') {
          i++
        }
      } else {
        return
      }
    }
  }
  const readString = (): string | null => {
    let value = ''
    let any = false
    for (;;) {
      skip()
      const m = /^([rRuU]?)(["'])/.exec(src.slice(i, i + 2))
      if (!m) {
        return any ? value : null
      }
      any = true
      const raw = m[1].toLowerCase() === 'r'
      const quote = m[2]
      i += m[0].length
      while (i < src.length && src[i] !== quote) {
        if (src[i] === '\\') {
          const next = src[i + 1]
          value +=
            raw || !'\\\'"nt'.includes(next) ? `\\${next}` : ({ n: '\n', t: '\t' }[next] ?? next)
          i += 2
        } else {
          value += src[i++]
        }
      }
      i++
    }
  }
  const skipUnknown = (): Literal => {
    let depth = 0
    while (i < src.length) {
      const c = src[i]
      if (c === '"' || c === "'") {
        readString()
        continue
      }
      if ('([{'.includes(c)) {
        depth++
      } else if (')]}'.includes(c)) {
        if (depth === 0) {
          break
        }
        depth--
      } else if (c === ',' && depth === 0) {
        break
      } else if (c === '#') {
        skip()
        continue
      }
      i++
    }
    return UNKNOWN
  }
  const value = (): Literal => {
    skip()
    const start = i
    let result: Literal = UNKNOWN
    const c = src[i]
    if (/["'rRuU]/.test(c) && /^[rRuU]?["']/.test(src.slice(i, i + 2))) {
      result = readString()
    } else if (c === '[' || c === '(') {
      const close = c === '[' ? ']' : ')'
      i++
      const items: Literal[] = []
      for (;;) {
        skip()
        if (src[i] === close) {
          i++
          break
        }
        items.push(value())
        skip()
        if (src[i] === ',') {
          i++
        } else if (src[i] !== close) {
          return skipUnknown()
        }
      }
      result = items
    } else {
      const m = /^(True|False|None|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?![\w.])/.exec(src.slice(i))
      if (m) {
        i += m[0].length
        result =
          m[1] === 'True' ? true : m[1] === 'False' ? false : m[1] === 'None' ? null : Number(m[1])
      }
    }
    skip()
    if (
      result !== UNKNOWN &&
      (src[i] === ',' || src[i] === '}' || src[i] === ']' || src[i] === ')')
    ) {
      return result
    }
    i = start
    return skipUnknown()
  }
  for (;;) {
    skip()
    if (src[i] === '}' || i >= src.length) {
      return out
    }
    const key = readString()
    skip()
    if (key === null || src[i] !== ':') {
      return out
    }
    i++
    out.set(key, value())
    skip()
    if (src[i] === ',') {
      i++
    }
  }
}

/** Chaves e literais dos blocos BRAKE_DEF / TUNE_DEF / NATIVE_DEF (e dos `.update({` deles) do texto. */
function scriptBlocks(src: string): Map<string, Literal> {
  const out = new Map<string, Literal>()
  const prefix: Record<string, string> = { BRAKE_DEF: 'brake.', TUNE_DEF: 'tune.', NATIVE_DEF: '' }
  const re = /^[ \t]*(BRAKE_DEF|TUNE_DEF|NATIVE_DEF)(?:\s*=\s*|\.update\()\{/gm
  for (const m of src.matchAll(re)) {
    const open = m.index + m[0].length - 1
    for (const [key, literal] of parseDictBlock(src, open)) {
      out.set(prefix[m[1]] + key, literal)
    }
  }
  for (const m of src.matchAll(/^MAC_(ALLOW|DENY)\s*=\s*([^(\n][^\n]*|\([\s\S]*?\)$)/gm)) {
    const literal = parseDictBlock(`{"rx": ${m[2]}}`, 0).get('rx')
    const path = m[1] === 'ALLOW' ? 'macAllow' : 'macDeny'
    if (out.get(path) === UNKNOWN && literal !== undefined) {
      out.set(path, Array.isArray(literal) ? literal[0] : literal)
    }
  }
  return out
}

const HOST = { platform: 'linux', cpus: 8 }
const sameLiteral = (a: ParamValue, b: Literal): boolean => JSON.stringify(a) === JSON.stringify(b)

describe('leitor dos blocos do script', () => {
  it('lê uma linha ou várias, comentários, strings coladas e expressões', () => {
    const src = [
      'X = 1',
      'BRAKE_DEF = {"a": 1, "b": True, "c": "x|y"}',
      'TUNE_DEF = {',
      '    "n": 3000,  # comentário, com vírgula',
      '    "rx": r"\\btsc\\b|a"',
      '          r"|b",',
      '    "calc": 6 * 3600,',
      '    "cond": 1 if LINUX else 2,',
      '    "nome": MAC_ALLOW,',
      '    "lista": [1, 2],',
      '    "classes": ((r"x", 1, 2), (r"y", 3, 4)),',
      '}',
      'TUNE_DEF.update({',
      '    "extra": 0.5,',
      '})'
    ].join('\n')
    const blocks = scriptBlocks(src)
    expect(blocks.get('brake.a')).toBe(1)
    expect(blocks.get('brake.b')).toBe(true)
    expect(blocks.get('brake.c')).toBe('x|y')
    expect(blocks.get('tune.n')).toBe(3000)
    expect(blocks.get('tune.rx')).toBe('\\btsc\\b|a|b')
    expect(blocks.get('tune.calc')).toBe(UNKNOWN)
    expect(blocks.get('tune.cond')).toBe(UNKNOWN)
    expect(blocks.get('tune.nome')).toBe(UNKNOWN)
    expect(blocks.get('tune.lista')).toEqual([1, 2])
    expect(blocks.get('tune.classes')).toEqual([
      ['x', 1, 2],
      ['y', 3, 4]
    ])
    expect(blocks.get('tune.extra')).toBe(0.5)
  })
})

describe('tabela de parâmetros do vps-heavy', () => {
  it('tem caminho único, padrão válido e rótulo em cada linha', () => {
    expect(PARAMS_BY_PATH.size).toBe(VPS_HEAVY_PARAMS.length)
    for (const def of VPS_HEAVY_PARAMS) {
      expect(def.label, def.path).not.toBe('')
      expect(def.description, def.path).not.toBe('')
      expect(def.path).toMatch(/^(?:(?:brake|tune)\.)?[A-Za-z]+$/)
      if (def.def !== null) {
        expect(coerceParamValue(def, def.def), def.path).toEqual(def.def)
      }
    }
  })

  it('espelha o padrão do painel com a mesma unidade', () => {
    const settings = DEFAULT_SCHEDULER_SETTINGS
    for (const def of VPS_HEAVY_PARAMS.filter((p) => p.panel)) {
      const { field, scale = 1 } = def.panel!
      const value = settings[field]
      expect(typeof value === 'number' ? value / scale : value, def.path).toEqual(def.def)
    }
  })

  it('bate com o ajuste do máximo automático que o Orca lê', () => {
    for (const [key, value] of Object.entries(DEFAULT_LEASE_TUNING)) {
      const def = PARAMS_BY_PATH.get(key)
      expect(def, key).toBeDefined()
      expect(paramDefault(def!, { platform: 'linux', cpus: os.cpus().length }), key).toEqual(value)
    }
  })

  it('preserva unidades e zeros ao editar os valores efetivos da faixa curta', () => {
    const native = { 'brake.shortMaxS': 120, 'brake.shortMaxMB': 0, 'tune.shortReserveMB': 1536 }
    const settings = overlayPanelSettings(DEFAULT_SCHEDULER_SETTINGS, native)
    expect(settings.shortLaneMaxMs).toBe(120000)
    expect(settings.shortLaneMemoryCapBytes).toBe(0)
    expect(settings.shortLaneReserveBytes).toBe(1610612736)
    expect(panelPatchToParams(settings)).toMatchObject(native)
  })

  it('troca o padrão no Mac e pelo número de núcleos', () => {
    const mac = effectiveParams({}, { platform: 'darwin', cpus: 10 })
    expect(mac['tune.marginMB']).toBe(2500)
    expect(mac['tune.maxCpuPerCore']).toBe(0.6)
    expect(mac['tune.minRun']).toBe(1)
    expect(mac.minJobs).toBe(6)
    expect(effectiveParams({}, HOST)['tune.marginMB']).toBe(3000)
  })

  it('ida e volta do texto das classes', () => {
    const def = PARAMS_BY_PATH.get('tune.classes')?.def
    const classes = Array.isArray(def) ? def.filter((c): c is ParamClass => Array.isArray(c)) : []
    expect(classes.length).toBeGreaterThan(0)
    expect(textToClasses(classesToText(classes))).toEqual(classes)
    expect(textToClasses('sem numeros')).toBeNull()
    expect(textToClasses('(rx 1 2')).toBeNull()
  })
})

function otherValue(def: ParamDef): ParamValue {
  switch (def.type) {
    case 'number': {
      const base = typeof def.def === 'number' ? def.def : 5
      const up = base + (def.step ?? 1)
      return def.max !== undefined && up > def.max ? base - (def.step ?? 1) : up
    }
    case 'boolean':
      return !def.def
    case 'text':
      return def.regex ? `${String(def.def)}|zz` : `${String(def.def)}x`
    case 'list':
      return [...(Array.isArray(def.def) ? def.def.map(String) : []), 'extra']
    case 'numbers':
      return [1, 2]
    case 'classes':
      return [['zz', 1, 2]]
  }
}

describe('gravar e ler cada caminho do native.json', () => {
  it('grava no lugar certo, lê de volta e apaga com null', async () => {
    for (const def of VPS_HEAVY_PARAMS) {
      const dir = await tempDir()
      await writeFile(
        path.join(dir, 'native.json'),
        JSON.stringify({ orca: '/x', brake: { keep: 1 } })
      )
      const value = otherValue(def)
      await patchNative(dir, { [def.path]: value })
      const file = JSON.parse(await readFile(path.join(dir, 'native.json'), 'utf8'))
      const [head, key] = def.path.includes('.') ? def.path.split('.') : [null, def.path]
      expect(head === null ? file[key] : file[head][key], def.path).toEqual(value)
      expect(file.brake.keep, def.path).toBe(1)
      expect((await readParams(dir, HOST))[def.path], def.path).toEqual(value)
      if (def.nullable) {
        await patchNative(dir, { [def.path]: null })
        expect((await readParams(dir, HOST))[def.path], def.path).toBeNull()
      }
    }
    // Uma gravação e duas leituras por linha da tabela: o prazo cresce com ela.
  }, 30_000)

  it('recusa caminho fora da tabela, tipo errado e regex inválida sem gravar nada', async () => {
    const dir = await tempDir()
    await writeFile(path.join(dir, 'native.json'), JSON.stringify({ orca: '/x' }))
    await expect(patchNative(dir, { 'brake.nope': 1 })).rejects.toThrow('invalid_param')
    await expect(patchNative(dir, { 'brake.sustainS': 'rápido' })).rejects.toThrow('invalid_param')
    await expect(patchNative(dir, { 'brake.neverPause': '(' })).rejects.toThrow('invalid_param')
    await expect(patchNative(dir, { 'brake.sustainS': 5, 'tune.headS': 'x' })).rejects.toThrow()
    expect(JSON.parse(await readFile(path.join(dir, 'native.json'), 'utf8'))).toEqual({
      orca: '/x'
    })
  })

  it('prende o número a min e max, e o painel mostra o valor do arquivo', async () => {
    const dir = await tempDir()
    await patchNative(dir, { 'brake.cpuPsiHigh': 500, 'tune.headS': 120 })
    const values = await readParams(dir, HOST)
    expect(values['brake.cpuPsiHigh']).toBe(100)
    expect(values['tune.headS']).toBe(120)
    expect(values['tune.ageS']).toBe(1200)
  })

  it('serializa gravações juntas sem perder nenhuma', async () => {
    const dir = await tempDir()
    await Promise.all(
      Array.from({ length: 20 }, (_, n) =>
        patchNative(dir, { [`tune.${n % 2 ? 'headS' : 'ageS'}`]: n })
      )
    )
    await Promise.all([
      patchNative(dir, { 'brake.sustainS': 7 }),
      patchNative(dir, { 'tune.rampS': 9 })
    ])
    const values = await readParams(dir, HOST)
    expect(values['brake.sustainS']).toBe(7)
    expect(values['tune.rampS']).toBe(9)
    expect(values['tune.headS']).toBe(19)
    expect(values['tune.ageS']).toBe(18)
  })

  it('espelha o painel nas unidades do script e só o que mudou', async () => {
    const dir = await tempDir()
    const after: SchedulerSettings = {
      ...DEFAULT_SCHEDULER_SETTINGS,
      shortLaneMaxMs: 120_000,
      shortLaneMemoryCapBytes: 2048 * 1024 ** 2,
      shortLaneReserveBytes: 2 * 1024 ** 3,
      shortLaneMinSamples: 4,
      shortLaneSlots: 3
    }
    await mirrorBrakeSettings(dir, DEFAULT_SCHEDULER_SETTINGS, after)
    expect(JSON.parse(await readFile(path.join(dir, 'native.json'), 'utf8'))).toEqual({
      nativeQueue: false,
      brake: { shortMaxS: 120, shortMaxMB: 2048, shortMinSamples: 4, shortExtra: 3 },
      tune: { shortReserveMB: 2048 }
    })
  })
})

describe('concorrência da VPS com vps-heavy: native.json é a fonte única', () => {
  const D = DEFAULT_SCHEDULER_SETTINGS
  const values = {
    minJobs: 3,
    maxJobs: 12,
    reserveMB: 1024,
    cpuLow: 0.7,
    cpuHigh: 0.95,
    raiseS: 45,
    lowerS: 20
  }

  it('lê os campos da VPS (e os limiares) do native.json; o Mac fica no painel', () => {
    const shown = overlayAutoMax(D, values)
    expect(shown.concurrencyFloor).toEqual({ vps: 3, mac: D.concurrencyFloor.mac })
    expect(shown.concurrencyCeiling).toEqual({ vps: 12, mac: D.concurrencyCeiling.mac })
    expect(shown.memoryReserveBytes).toEqual({
      vps: 1024 * 1024 ** 2,
      mac: D.memoryReserveBytes.mac
    })
    expect(shown).toMatchObject({
      concurrencyCpuLow: 0.7,
      concurrencyCpuHigh: 0.95,
      concurrencyRaiseIntervalMs: 45_000,
      concurrencyLowerIntervalMs: 20_000
    })
    // Reserva vazia no arquivo: vale a do painel.
    expect(overlayAutoMax(D, { ...values, reserveMB: null }).memoryReserveBytes).toEqual(
      D.memoryReserveBytes
    )
  })

  it('grava na unidade do script; mudança só do Mac não vai ao arquivo', () => {
    const shown = overlayAutoMax(D, values)
    expect(
      autoMaxPatchToParams(
        {
          concurrencyFloor: { ...shown.concurrencyFloor, vps: 4 },
          memoryReserveBytes: { ...shown.memoryReserveBytes, vps: 2 * 1024 ** 3 },
          concurrencyRaiseIntervalMs: 90_000,
          concurrencyCpuLow: 0.6
        },
        shown
      )
    ).toEqual({ minJobs: 4, reserveMB: 2048, raiseS: 90, cpuLow: 0.6 })
    expect(
      autoMaxPatchToParams({ concurrencyCeiling: { ...shown.concurrencyCeiling, mac: 7 } }, shown)
    ).toEqual({})
    expect(autoMaxPatchToParams({ shortLaneSlots: 3 }, shown)).toEqual({})
  })

  it('restaurar padrão apaga os campos do native.json e o script volta ao padrão do host', async () => {
    const dir = await tempDir()
    await writeFile(path.join(dir, 'native.json'), JSON.stringify(values))
    await patchNative(dir, Object.fromEntries(AUTO_MAX_PATHS.map((p) => [p, null])))
    const file = JSON.parse(await readFile(path.join(dir, 'native.json'), 'utf8'))
    expect(AUTO_MAX_PATHS.filter((p) => p in file)).toEqual([])
    const back = await readParams(dir, HOST)
    for (const p of AUTO_MAX_PATHS) {
      expect(back[p], p).toEqual(effectiveParams({}, HOST)[p])
    }
  })

  it('vale no plano também para o `orca queue run` da VPS, preso ao `vps-heavy slots`', async () => {
    const dir = await tempDir()
    await writeFile(path.join(dir, 'native.json'), JSON.stringify(values))
    const file = path.join(dir, 'max-jobs')
    const plan = () => planInputs(D, 1000, [], [], file).then((r) => r.settings)
    // Sem o arquivo: 9, o padrão de `vps-heavy slots`.
    expect((await plan()).concurrencyCeiling.vps).toBe(9)
    await writeFile(file, '5\n')
    const settings = await plan()
    expect(settings.concurrencyCeiling).toEqual({ vps: 5, mac: D.concurrencyCeiling.mac })
    expect(settings.concurrencyFloor.vps).toBe(3)
    // Mínimo acima das vagas: preso ao teto.
    await writeFile(file, '2\n')
    expect((await plan()).concurrencyFloor.vps).toBe(2)
    expect(settings.concurrencyCpuLow).toBe(0.7)
    expect(settings.memoryReserveBytes.vps).toBe(1024 * 1024 ** 2)
  })
})

describe('tabela x script vps-heavy', () => {
  it('toda chave dos blocos do script tem linha na tabela, com o mesmo padrão', async () => {
    const blocks = scriptBlocks(await readFile(SCRIPT, 'utf8'))
    expect(blocks.size).toBeGreaterThan(50)
    const missing = [...blocks.keys()].filter((key) => !PARAMS_BY_PATH.has(key))
    expect(missing, 'chave do script sem linha na tabela').toEqual([])
    const different = [...blocks]
      .filter(
        ([key, literal]) =>
          literal !== UNKNOWN && !sameLiteral(PARAMS_BY_PATH.get(key)!.def, literal)
      )
      .map(
        ([key, literal]) =>
          `${key}: tabela ${JSON.stringify(PARAMS_BY_PATH.get(key)!.def)} script ${JSON.stringify(literal)}`
      )
    expect(different, 'padrão diferente do script').toEqual([])
  })

  it('toda linha da tabela existe no script (menos o que o Orca lê sozinho)', async () => {
    const blocks = scriptBlocks(await readFile(SCRIPT, 'utf8'))
    const orcaOnly = new Set([...Object.keys(DEFAULT_LEASE_TUNING), 'projectBoost'])
    const extra = VPS_HEAVY_PARAMS.map((p) => p.path).filter(
      (p) => !orcaOnly.has(p) && !blocks.has(p)
    )
    expect(extra, 'linha da tabela sem chave no script').toEqual([])
  })
})
