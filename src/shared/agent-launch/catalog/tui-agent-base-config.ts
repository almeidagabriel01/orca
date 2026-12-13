import type { TuiAgentConfigSource } from './tui-agent-config-types'

// Shared with the 9router agents, which run these CLIs; Orca's spawn adds the router's endpoint.
export const CLAUDE_CONFIG_SOURCE: TuiAgentConfigSource = {
  detectCmd: 'claude',
  promptInjectionMode: 'argv',
  // Why: a trailing `--disallowedTools Agent` or `--debug` default arg would take the prompt as its value (#48072).
  argvPromptSeparator: '--',
  pasteNeedsTypedRequest: true,
  // Native --prefill avoids paste-after-ready races (https://github.com/stablyai/orca/pull/926).
  draftPromptFlag: '--prefill',
  preflightTrust: 'claude',
  // Why: CLAUDE_CODE_DISABLE_TERMINAL_TITLE drops the `✳` title tui-idle waits on (#22655).
  draftPasteReadySignal: 'claude-composer-prompt',
  workerStartReadsComposerMarker: true,
  // Why: Claude decodes CSI-u Ctrl+Enter on local ConPTY; CR made a remapped ctrl+enter act as Enter (#29711).
  ctrlEnterEncoding: 'csi-u',
  // Why: mitigation for Claude Code reading CSI 3;5~ as Delete, even in kitty mode; \ed deletes the next word (#65693).
  ctrlDeleteEncoding: 'esc-d'
}
export const CODEX_CONFIG_SOURCE: TuiAgentConfigSource = {
  detectCmd: 'codex',
  promptInjectionMode: 'argv',
  // Why: without it clap reads `- [ ] …`/`-zz` as flags, `exec`/`help` as subcommands, and a trailing `--image` takes the prompt.
  argvPromptSeparator: '--',
  windowsInputRecordPasteNewline: 'alt-enter',
  preflightTrust: 'codex',
  draftPasteReadySignal: 'codex-composer-prompt',
  draftPasteReadyTimeoutMs: 20_000,
  submitRetryDelayMs: 1200
}
