import type { TuiAgent } from '../catalog/tui-agent'

/** A bare switch, or an option and the value that makes it full access. */
export type FullAccessForm = readonly [flag: string, value?: string]

const CLAUDE_FORMS: readonly FullAccessForm[] = [
  ['--dangerously-skip-permissions'],
  ['--allow-dangerously-skip-permissions'],
  ['--permission-mode', 'bypassPermissions']
]

const CODEX_FORMS: readonly FullAccessForm[] = [
  ['--yolo'],
  ['-s', 'danger-full-access'],
  ['--sandbox', 'danger-full-access']
]

// Other spellings of each agent's bypass, beside the one Orca itself passes.
export const EXTRA_FULL_ACCESS_FORMS: Partial<Record<TuiAgent, readonly FullAccessForm[]>> = {
  claude: CLAUDE_FORMS,
  'nine-router': CLAUDE_FORMS,
  'claude-agent-teams': CLAUDE_FORMS,
  openclaude: CLAUDE_FORMS,
  codebuddy: CLAUDE_FORMS,
  qoder: CLAUDE_FORMS,
  'qoder-cn': CLAUDE_FORMS,
  opencode: [['--dangerously-skip-permissions']],
  kilo: [['--dangerously-skip-permissions']],
  codex: CODEX_FORMS,
  'nine-router-codex': CODEX_FORMS,
  grok: [['--always-approve'], ['--yolo'], ['--dangerously-skip-permissions']],
  gemini: [['-y'], ['--approval-mode', 'yolo']],
  'qwen-code': [['--yolo'], ['-y']],
  antigravity: [['-dangerously-skip-permissions']],
  cursor: [['--force'], ['-f']],
  copilot: [['--allow-all'], ['--allow-all-tools'], ['--allow-all-paths'], ['--allow-all-urls']],
  devin: [['--permission-mode', 'dangerous']],
  kiro: [['-a']],
  crush: [['-y']]
}

/** The stock Codex CLI, launched directly or through the 9router. */
export const isCodexCli = (agent: TuiAgent): boolean =>
  agent === 'codex' || agent === 'nine-router-codex'
