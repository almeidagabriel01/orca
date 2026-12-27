import {
  CLOUD_BRANCH_REPORT_COMMAND,
  CLOUD_OPTIONS_LABEL,
  CLOUD_RESULT_LABEL,
  CLOUD_RESULT_OUTCOMES,
  cloudPatchReportCommand,
  type AgentSessionCloudRun,
  type CloudResultOutcome
} from '#shared/agent-launch/cloud/cloud-run-contract'

/** How the result of a person's chat comes back: the way its code went. */
function handBack({ source, commit }: Pick<AgentSessionCloudRun, 'source' | 'commit'>): string {
  if (source === 'github') {
    return `- If you changed files, commit them and push your branch. Then run this as your last command: ${CLOUD_BRANCH_REPORT_COMMAND}`
  }
  return `- Don't push. If you changed files, commit everything, then run this command alone, as your last command: ${cloudPatchReportCommand(commit)}`
}

/** The lines a session is told to end with; a worker's brief already lists them. */
const OUTCOME_LINES = CLOUD_RESULT_OUTCOMES.map(
  (outcome) => `${CLOUD_RESULT_LABEL} ${outcome}`
).join('\n')

/** A chat a person opened gets the rules a worker's brief carries; a brief already has them. */
export function withClaudeCloudRules(
  task: string,
  run: Pick<AgentSessionCloudRun, 'source' | 'commit'>
): string {
  if (task.includes(OUTCOME_LINES)) {
    return task
  }
  return `${task}

Rules for this cloud session:
- Don't start other agents or sessions, and don't schedule anything for later.
- Don't open a pull request.
- Never put secrets or tokens in your replies.
- Don't use a question tool. If you can't go on without an answer, stop and ask in your reply.
${handBack(run)}

Every time you stop, end with one message whose first line is exactly one of these:
${OUTCOME_LINES}
For ${CLOUD_RESULT_LABEL} question, also add one line with the choices, exactly in this form:
${CLOUD_OPTIONS_LABEL} first choice | second choice`
}

const RESULT_LINE = new RegExp(
  `^[\\s*_\`#>]*${CLOUD_RESULT_LABEL}\\s*(${CLOUD_RESULT_OUTCOMES.join('|')})[\\s*_\`.]*$`,
  'gim'
)

/** The outcome of the last `RESULT:` line in what Claude said; null without one. */
export function claudeCloudResult(text: string): CloudResultOutcome | null {
  const named = [...text.matchAll(RESULT_LINE)].at(-1)?.[1]?.toLowerCase()
  return CLOUD_RESULT_OUTCOMES.find((outcome) => outcome === named) ?? null
}
