import { cloudChatProvider, type CloudChatAgent } from '#shared/agent-launch/cloud/cloud-chat-agent'
import { typedByGuest } from '#shared/agent-session/journal/agent-journal-typed-by'
import type { AgentJournalMessageItem } from '#shared/agent-session/journal/agent-session-journal-types'
import { getStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { CloudWorkerBlock } from './cloud-worker-admission'

/** Not the files and folders named after them. */
const VENDOR_NAMES: Record<CloudChatAgent, RegExp> = {
  'claude-cloud': /(?<![./])claude(?!\.md|\/)|anthropic/i,
  'codex-cloud': /(?<![./])codex(?!\/)|openai|chatgpt/i
}
const CLOUD_WORD = /cloud|nube|nuvem|nuage|облак|bulut|雲|云|クラウド|클라우드/i

/** Typed by the person at an Orca window or phone: not by an agent's CLI, another account or Orca. */
function typedByPerson(message: AgentJournalMessageItem): boolean {
  const { typedBy } = message
  return (
    message.role === 'user' &&
    !message.from &&
    !message.origin &&
    (typedBy?.by === 'host' ||
      (typedBy?.by === 'device' && typedBy.own !== false && !typedBy.guest))
  )
}

/** The last message of a teammate the agent is shared with starts nothing on the owner's account. */
export async function guestAskedBlock(sessionId: string): Promise<CloudWorkerBlock | null> {
  const reads = await getStructuredAgentSessionHost()?.journalReads(sessionId)
  let last = { sequence: -1, guest: false }
  await reads?.visitItems({ kinds: ['message'] }, (_id, sequence, body) => {
    if (
      body.kind === 'message' &&
      body.role === 'user' &&
      body.typedBy &&
      // Another agent's note doesn't make the task the owner's.
      (body.typedBy.by !== 'agent' || typedByGuest(body)) &&
      sequence > last.sequence
    ) {
      last = { sequence, guest: typedByGuest(body) }
    }
  })
  return last.guest
    ? {
        code: 'cloud_worker_needs_owner',
        message:
          'The last message came from a teammate, and only the owner of the account can start a cloud session. Do the task here without --cloud, or ask the owner.'
      }
    : null
}

/** An agent stays with its own vendor's cloud until the person names another one in the chat. The
 *  words can't tell a request from a refusal, so this only backs up the agent's own reading. */
export async function otherVendorBlock(
  sessionId: string,
  ownAgent: string,
  agent: CloudChatAgent
): Promise<CloudWorkerBlock | null> {
  const { localAgent, label } = cloudChatProvider(agent)
  if (localAgent === ownAgent) {
    return null
  }
  const reads = await getStructuredAgentSessionHost()?.journalReads(sessionId)
  let named = false
  await reads?.visitItems({ kinds: ['message'] }, (_id, _sequence, body) => {
    if (named || body.kind !== 'message' || !typedByPerson(body)) {
      return
    }
    const text = body.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('\n')
    named = VENDOR_NAMES[agent].test(text) && CLOUD_WORD.test(text)
  })
  return named
    ? null
    : {
        code: 'cloud_worker_other_vendor',
        message: `The person hasn't asked for ${label} in this chat, and starting it sends the task to another company. Leave out --agent to use your own provider's cloud, or ask the person first.`
      }
}
