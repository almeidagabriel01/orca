import type { TuiAgent } from '../catalog/tui-agent'
import { EXTRA_FULL_ACCESS_FORMS as AGENT_FORMS } from './agent-full-access-flags'

/** Each agent's other bypass spellings; the 9router agents run the stock Claude and Codex CLIs. */
export const EXTRA_FULL_ACCESS_FORMS: typeof AGENT_FORMS = {
  ...AGENT_FORMS,
  'nine-router': AGENT_FORMS.claude,
  'nine-router-codex': AGENT_FORMS.codex
}

/** The stock Codex CLI, launched directly or through the 9router. */
export const isCodexCli = (agent: TuiAgent): boolean =>
  agent === 'codex' || agent === 'nine-router-codex'
