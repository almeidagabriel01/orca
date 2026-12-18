/** Regra por condição que o script do vps-heavy aprende (`learned-rules.json`). */
export type LearnedRule = {
  id: string
  kind: 'load' | 'pair'
  cpuPsi?: number
  heavy?: number
  classes?: string[]
  hits: number
  first: number
  last: number
  why: string
}
