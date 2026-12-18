import { readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { LearnedRule } from '../../shared/job-scheduler/vps-heavy-learned-rules'

const FILE = 'learned-rules.json'

function isRule(value: unknown): value is LearnedRule {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'id') === 'string' &&
    (Reflect.get(value, 'kind') === 'load' || Reflect.get(value, 'kind') === 'pair')
  )
}

async function readFileRules(dir: string): Promise<unknown[]> {
  try {
    const raw: unknown = JSON.parse(await readFile(path.join(dir, FILE), 'utf8'))
    const rules = typeof raw === 'object' && raw !== null ? Reflect.get(raw, 'rules') : null
    return Array.isArray(rules) ? rules : []
  } catch {
    return []
  }
}

export async function readLearnedRules(dir: string): Promise<LearnedRule[]> {
  return (await readFileRules(dir)).filter(isRule)
}

/** Apaga uma regra pelo id; o script regrava o arquivo sob a trava dele (corrida rara, sem efeito além de a regra voltar). */
export async function deleteLearnedRule(dir: string, id: string): Promise<LearnedRule[]> {
  const rules = (await readFileRules(dir)).filter((rule) => !(isRule(rule) && rule.id === id))
  const file = path.join(dir, FILE)
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify({ rules }, null, 1))
  await rename(tmp, file)
  return rules.filter(isRule)
}
