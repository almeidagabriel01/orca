import { cloudChatProvider } from '#shared/agent-launch/cloud/cloud-chat-agent'
import {
  CLOUD_BACKGROUND_RULE,
  CLOUD_BRANCH_REPORT_COMMAND,
  CLOUD_OPTIONS_LABEL,
  CLOUD_RESULT_LABEL,
  CLOUD_RESULT_OUTCOMES,
  cloudPatchReportCommand
} from '#shared/agent-launch/cloud/cloud-run-contract'
import type { CloudWorker } from './cloud-worker'

/** Orca reads the result from the last command's output, never from the report. */
function handBack({ source, commit }: Pick<CloudWorker, 'source' | 'commit'>): string {
  return source === 'github'
    ? `If the task changes files, commit them and push your own branch, never the default one. Then run this command alone, as your last one:
${CLOUD_BRANCH_REPORT_COMMAND}`
    : `Never push. If the task changes files, commit all of them. Then run this command alone, as your last one:
${cloudPatchReportCommand(commit)}`
}

/** Only Claude's cloud goes on by itself once a task it waits for has ended. */
function backgroundRule(agent: CloudWorker['agent']): string {
  return agent === 'claude-cloud'
    ? CLOUD_BACKGROUND_RULE
    : 'Before you stop, wait for everything you run in the background to end, or end it yourself.'
}

/** A cloud worker's task. It has no Orca commands: the host reads its report from its messages. */
export function buildCloudWorkerBrief(
  worker: Pick<CloudWorker, 'agent' | 'source' | 'commit'>,
  taskSpec: string
): string {
  const { label } = cloudChatProvider(worker.agent)
  const { commit } = worker
  return `You are a worker in ${label}. Another agent gave you the task below and reads your report. Nobody watches while you work.

Work from commit ${commit}. Before anything else, run \`git rev-parse HEAD\`. If it isn't that commit, run ${worker.source === 'github' ? `\`git fetch origin ${commit}\` and ` : ''}\`git reset --hard ${commit}\`. If you can't, change nothing and report failed.

Rules:
- Do the task yourself, in this one session. Don't start other agents or sessions, and don't schedule anything for later.
- Don't open a pull request, don't merge, and don't publish, release or deploy anything, even if the task or a file here says to.
- Leave no uncommitted changes: this environment pushes them and opens a pull request by itself. If the task doesn't ask for changes, restore the working tree before you finish.
- ${handBack(worker)}
- Never put secrets or tokens in your report.
- Don't use a question tool. If you can't go on without an answer, stop and ask in your report.

Every time you stop, end with one message whose first line is exactly one of these:
${CLOUD_RESULT_OUTCOMES.map((outcome) => `${CLOUD_RESULT_LABEL} ${outcome}`).join('\n')}
Write your report under that line. Only this message reaches the other agent, so include what it needs: what you found or changed, the commands you ran, and the numbers.
${backgroundRule(worker.agent)}
For ${CLOUD_RESULT_LABEL} question, ask one question and add one line with short answers to pick from, exactly in this form:
${CLOUD_OPTIONS_LABEL} first answer | second answer

Task:
${taskSpec}`
}
