import type { JobSignature } from '../../shared/job-scheduler/job-scheduler-types'

const SHELL_WRAPPERS = new Set(['sh', 'bash', 'zsh', 'env', 'nice', 'time', 'nohup', 'timeout'])
// Flags voláteis: valem só para uma execução (porta, pid, arquivo temporário, semente).
const VOLATILE_FLAG =
  /^--?(port|pid|seed|out(?:put)?(?:-?dir|-?file)?|tmp(?:dir)?|run-?id|branch|ref|sha|id|cache-?dir)(=|$)/i

export function normalizeToken(token: string): string {
  if (/^[0-9a-f]{7,}$/i.test(token) && /\d/.test(token)) {
    return '<hash>'
  }
  if (/^\d+$/.test(token)) {
    return '<n>'
  }
  if (token.startsWith('/') || token.startsWith('~') || /^[A-Za-z]:[\\/]/.test(token)) {
    // Mantém só o último segmento: o repo já está na chave.
    const base =
      token
        .replace(/[\\/]+$/, '')
        .split(/[\\/]/)
        .pop() ?? ''
    return base ? `<path>/${base}` : '<path>'
  }
  return token
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<uuid>')
    .replace(/\b[0-9a-f]{12,}\b/gi, '<hash>')
    .replace(/=\d+$/, '=<n>')
}

const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|py|rb|go|java|kt|spec|test)["']?$/

const SECRET_NAME = '(?:token|secret|passw(?:or)?d|api[-_]?key|key|auth|credential|cookie)'
const SECRET_PATTERNS: [RegExp, string][] = [
  [
    new RegExp(`\\b([\\w-]*${SECRET_NAME}[\\w-]*)(=|:\\s*)("[^"]*"|'[^']*'|\\S+)`, 'gi'),
    '$1$2<secret>'
  ],
  [
    new RegExp(`(--?[\\w-]*${SECRET_NAME}[\\w-]*)\\s+(?!-)("[^"]*"|'[^']*'|\\S+)`, 'gi'),
    '$1 <secret>'
  ],
  [/\b(Bearer|Basic)\s+[\w.+/=-]+/gi, '$1 <secret>'],
  [/(:\/\/)[^/\s:@]+:[^/\s@]+@/g, '$1<secret>@'],
  [/\b(sk|pk|rk|ghp|gho|ghs|github_pat|xox[abp]|AKIA|eyJ)[\w.-]{10,}/g, '<secret>'],
  [/(\s-u\s+)\S+:\S+/g, '$1<secret>']
]

/** Nada de segredo no histórico: a chave guarda o comando. */
export function redactSecrets(command: string): string {
  return SECRET_PATTERNS.reduce((text, [rx, to]) => text.replace(rx, to), command)
}

export function normalizeCommand(command: string): string {
  const tokens = redactSecrets(command).trim().split(/\s+/).filter(Boolean)
  while (tokens.length > 1 && SHELL_WRAPPERS.has(tokens[0]!.split('/').pop()!)) {
    tokens.shift()
    // `bash -lc "..."`, `timeout 30`: descarta as opções do wrapper.
    while (tokens.length > 1 && (tokens[0]!.startsWith('-') || /^\d+$/.test(tokens[0]!))) {
      tokens.shift()
    }
  }
  const out: string[] = []
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!.replace(/^["']|["']$/g, '')
    if (VOLATILE_FLAG.test(t)) {
      // `--port 3000` consome o valor.
      if (!t.includes('=') && i + 1 < tokens.length && !tokens[i + 1]!.startsWith('-')) {
        i++
      }
      continue
    }
    const script = i === 1 && /^(?:python[\d.]*|node|bun)$/.test(out[0] ?? '')
    if (i > 0 && !script && SOURCE_FILE.test(t)) {
      let end = i + 1
      while (end < tokens.length && SOURCE_FILE.test(tokens[end]!)) {
        end++
      }
      if (end > i + 1) {
        out.push('<files>')
        i = end - 1
        continue
      }
    }
    if ((i === 0 || script) && /\.(?:sh|bash|py|[cm]?[jt]s)$/.test(t)) {
      out.push(t.replace(/^\.\//, '').replace(/^.*\/workspaces\/[^/]+\/[^/]+\//, ''))
    } else {
      out.push(i === 0 ? t.split('/').pop()! : normalizeToken(t))
    }
  }
  return out.join(' ')
}

export function repoNameFromCwd(cwd: string): string {
  const parts = cwd.split(/[\\/]/).filter(Boolean)
  // Worktrees ficam em .../workspaces/<repo>/<branch>: o repo é o segmento antes da branch.
  const i = parts.lastIndexOf('workspaces')
  if (i !== -1 && parts[i + 1]) {
    return parts[i + 1]!
  }
  const projects = parts.lastIndexOf('projects')
  if (projects !== -1 && parts[projects + 2]) {
    return parts[projects + 2]!
  }
  return parts.at(-1) ?? ''
}

export function computeSignature(command: string, cwd: string): JobSignature {
  const normalizedCommand = normalizeCommand(command)
  const repo = repoNameFromCwd(cwd)
  const kind = normalizedCommand.split(' ')[0] ?? ''
  return {
    key: `${repo}::${normalizedCommand}`,
    repo,
    normalizedCommand,
    kind
  }
}
