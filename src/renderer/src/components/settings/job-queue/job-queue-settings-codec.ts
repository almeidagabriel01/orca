// Conversão entre o que o campo mostra (linhas de texto) e o que o planejador guarda.

export function linesToList(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

/** Linhas inválidas como regex; a lista vazia significa tudo certo. */
export function invalidPatterns(lines: string[]): string[] {
  return lines.filter((line) => {
    try {
      new RegExp(line)
      return false
    } catch {
      return true
    }
  })
}

/** "chave=valor" por linha; linhas sem '=' ou com chave/valor vazio são descartadas. */
export function parsePairs(text: string): [string, string][] {
  return linesToList(text).flatMap((line) => {
    const at = line.lastIndexOf('=')
    const key = line.slice(0, at).trim()
    const value = line.slice(at + 1).trim()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a two-element array literal built from two strings.
    return at > 0 && key && value ? [[key, value] as [string, string]] : []
  })
}

export const pairsToText = (pairs: [string, string | number][]): string =>
  pairs.map(([k, v]) => `${k}=${v}`).join('\n')
