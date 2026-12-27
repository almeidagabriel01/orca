import { readFile } from 'node:fs/promises'
import type { CloudChatAgent } from '#shared/agent-launch/cloud/cloud-chat-agent'
import type { CloudResultOutcome } from '#shared/agent-launch/cloud/cloud-run-contract'
import { isCloudChatAgent } from '#shared/agent-launch/cloud/cloud-chat-agent'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import {
  cloudChatThreadPath,
  cloudChatThreadsDirectory,
  parseCloudChatThread
} from '../bridge/cloud-chat-thread'
import type { CloudChatTurnEnd, CloudReadFacts } from '../bridge/cloud-chat-turn'
import { claudeCloudSessionUrl, isClaudeCloudSessionId } from '../claude/claude-cloud-session-id'
import { isFileMissing } from '#shared/errors/errno-code'

/** The page of a cloud conversation; null where the vendor's CLI never names one. */
const THREAD_URL: Record<CloudChatAgent, ((threadId: string) => string | null) | null> = {
  'claude-cloud': (threadId) =>
    isClaudeCloudSessionId(threadId) ? claudeCloudSessionUrl(threadId) : null,
  'codex-cloud': null
}

export type CloudChatThreadFacts = {
  url: string | null
  end: CloudChatTurnEnd | null
  read?: CloudReadFacts
  /** The last `RESULT:` of the current message; null while it has none. */
  result?: CloudResultOutcome | null
}

/** What a cloud chat's bridge last wrote down about its conversation. */
export async function readCloudChatThread(
  {
    deps
  }: {
    deps: {
      journalDatabase: Pick<StructuredAgentSessionHost['deps']['journalDatabase'], 'stateDirectory'>
      store: Pick<StructuredAgentSessionHost['deps']['store'], 'getConversation'>
    }
  },
  sessionId: string
): Promise<CloudChatThreadFacts> {
  const none = { url: null, end: null }
  const record = deps.store.getConversation(sessionId)
  const nativeId = record?.providerHandleChain.at(-1)?.handle.nativeId
  if (!record || !nativeId || !isCloudChatAgent(record.provider)) {
    return none
  }
  try {
    const directory = cloudChatThreadsDirectory(deps.journalDatabase.stateDirectory)
    const path = cloudChatThreadPath(directory, nativeId)
    if (!path) {
      return none
    }
    const { threadId, end, read, seen, sending } = parseCloudChatThread(
      await readFile(path, 'utf8')
    )
    return {
      result: sending ? null : (seen?.result ?? null),
      url: threadId && (THREAD_URL[record.provider]?.(threadId) ?? null),
      end,
      ...(read ? { read } : {})
    }
  } catch (error) {
    if (!isFileMissing(error)) {
      console.warn('[cloud-chat] could not read a cloud conversation', error)
    }
    return none
  }
}
