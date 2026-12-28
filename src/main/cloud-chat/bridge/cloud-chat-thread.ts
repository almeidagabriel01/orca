import { join } from 'node:path'
import { CLOUD_RESULT_OUTCOMES } from '#shared/agent-launch/cloud/cloud-run-contract'
import { parseCloudStartSource, type CloudStartSource } from './cloud-chat-start-source'
import { jsonField } from './cloud-cli-json'
import type { CloudChatTurnEnd, CloudReadFacts, CloudSessionSeen } from './cloud-chat-turn'

const SESSION_ID = /^[0-9a-f-]{36}$/

export type CloudChatThread = {
  threadId: string | null
  /** What the conversation started from; absent when the vendor has no such check. */
  run?: CloudStartSource
  readTo: string | null
  /** Set from each message until its turn is seen to end. */
  unsettled: boolean
  /** How the newest turn ended; null while one runs, and after one that failed. */
  end: CloudChatTurnEnd | null
  /** The first message, until the vendor names its conversation. After a stop the next one brings it along. */
  stoppedStart: string | null
  /** What the chat's status says about the reading. */
  read?: CloudReadFacts
  /** How the session stood at `readTo`. */
  seen?: CloudSessionSeen
  /** A message is on its way that the vendor hasn't confirmed. */
  sending?: true
}

const ENDS: readonly unknown[] = [
  'completed',
  'stopped',
  'unread',
  'question'
] satisfies CloudChatTurnEnd[]
const isEnd = (value: unknown): value is CloudChatTurnEnd => ENDS.includes(value)

const READ_STATES = ['working', 'waiting', 'done', 'failed', 'unreadable'] as const

function parseSeen(saved: unknown): CloudSessionSeen {
  const over = jsonField(saved, 'over')
  const result = jsonField(saved, 'result')
  const background = jsonField(saved, 'background')
  return {
    over: over === 'ended' || over === 'stopped' ? over : null,
    result: CLOUD_RESULT_OUTCOMES.find((outcome) => outcome === result) ?? null,
    ...(typeof background === 'number' ? { background } : {})
  }
}

function parseReadFacts(saved: unknown): CloudReadFacts {
  const readState = READ_STATES.find((state) => state === jsonField(saved, 'readState'))
  const quietSince = jsonField(saved, 'quietSince')
  const readAt = jsonField(saved, 'readAt')
  const problem = jsonField(saved, 'accountProblem')
  return {
    ...(readState ? { readState } : {}),
    ...(typeof quietSince === 'number' ? { quietSince } : {}),
    ...(typeof readAt === 'number' ? { readAt } : {}),
    ...(jsonField(saved, 'sessionMissing') === true ? { sessionMissing: true } : {}),
    ...(problem === 'cloud_account_not_connected' || problem === 'cloud_account_changed'
      ? { accountProblem: problem }
      : {})
  }
}

/** Where the bridges keep their threads, under Orca's own state. */
export function cloudChatThreadsDirectory(stateDirectory: string): string {
  return join(stateDirectory, 'cloud-chats')
}

/** Null for anything that isn't a session id, which never reaches the file system. */
export function cloudChatThreadPath(directory: string, sessionId: string): string | null {
  return SESSION_ID.test(sessionId) ? join(directory, `${sessionId}.json`) : null
}

export function parseCloudChatThread(text: string): CloudChatThread {
  const saved: unknown = JSON.parse(text)
  const {
    threadId,
    run,
    readTo,
    unsettled,
    end,
    stoppedStart,
    read,
    seen,
    sending
  }: { [Key in keyof CloudChatThread]?: unknown } = Object(saved)
  const started = parseCloudStartSource(run)
  return {
    threadId: typeof threadId === 'string' ? threadId : null,
    ...(started ? { run: started } : {}),
    readTo: typeof readTo === 'string' ? readTo : null,
    unsettled: unsettled === true,
    end: isEnd(end) ? end : null,
    stoppedStart: typeof stoppedStart === 'string' ? stoppedStart : null,
    ...(read ? { read: parseReadFacts(read) } : {}),
    ...(seen ? { seen: parseSeen(seen) } : {}),
    ...(sending === true ? { sending: true } : {})
  }
}
