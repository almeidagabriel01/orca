import { setTimeout as wait } from 'node:timers/promises'
import { CLOUD_NEW_SESSION_PREFIX } from '#shared/agent-launch/cloud/cloud-read-actions'
import { readCloudResultLine } from '#shared/agent-launch/cloud/cloud-result-lines'
import type {
  CloudResultOutcome,
  CloudStartProblem
} from '#shared/agent-launch/cloud/cloud-run-contract'
import {
  CloudChatTurnError,
  saysUsageLimit,
  type CloudChatTurnEnd,
  type CloudChatTurnInput,
  type CloudReadFacts,
  type StartCloudChatTurn
} from '../bridge/cloud-chat-turn'
import { asksToReadOnly } from '../bridge/cloud-chat-read-only'
import {
  noteCopyNeeded,
  type CloudStartSource,
  type CloudStartTicket
} from '../bridge/cloud-chat-start-source'
import { backgroundTaskChange } from './claude-cloud-background'
import type { ClaudeCloudProgram } from './claude-cloud-events'
import { claudeCloudEventsReader, claudeCloudTool, readClaudeCloudNews } from './claude-cloud-reply'
import { claudeCloudGoal } from './claude-cloud-rules'
import { claudeCloudFailure, saysNoSession, sendToClaudeCloudSession } from './claude-cloud-send'
import { claudeCloudSessionUrl, namesClaudeCloudSession } from './claude-cloud-session-id'
import { startClaudeCloudSession } from './claude-cloud-start'
import type { ClaudeCloudRow } from './claude-cloud-transcript'

const FIRST_READ_MS = 4_000
const READ_STEP_MS = 1_500
const LONGEST_WAIT_MS = 60_000
/** Reads that may fail in a row before the turn's outcome is reported as unknown. */
const MAX_MISSES = 5
/** How long Claude may take to read a message before the chat says it still waits. */
const UNREAD_AFTER_MS = 90_000
/** The same for a new session, whose environment is set up first. */
const UNSTARTED_AFTER_MS = 15 * 60_000
/** How long a session must stay idle to be done with a message it got while it was still busy. */
const IDLE_MS = 20_000
/** A turn that ends without a `RESULT:` line may go on by itself; Orca keeps reading this long. */
const RESULT_WAIT_MS = 10 * 60_000
/** The same while a background task may still wake it: the longest one Claude Code lets a command run. */
const BACKGROUND_WAIT_MS = 2 * 60 * 60_000
/** A working session that says nothing this long gets a notice; reading goes on. */
const QUIET_MS = 30 * 60_000
/**
 * How long Stop lets a running start or send finish. A start that is cut off loses the session's id,
 * and the next message would then begin a second session that knows nothing of the first.
 */
const STOP_GRACE_MS = 10_000
const MATCHED_CHARS = 60
/** Linux takes no longer single argument than 128 KB, and a session starts on one. */
const MAX_GOAL_BYTES = 120_000

const squeeze = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** Each read runs Claude Code for some seconds, so a long turn is read less and less often. */
function pauseBefore(reads: number): number {
  return Math.min(FIRST_READ_MS + reads * READ_STEP_MS, LONGEST_WAIT_MS)
}

function checkGoal(task: string, goal: string): void {
  if (namesClaudeCloudSession(task)) {
    throw new CloudChatTurnError(
      'failed',
      'This message is only a link to a cloud session. Add what Claude should do with it.'
    )
  }
  if (Buffer.byteLength(goal) > MAX_GOAL_BYTES) {
    throw new CloudChatTurnError(
      'failed',
      'This conversation is too long to start a cloud session with. Start a new chat in the cloud instead.'
    )
  }
}

/** Why the chat's login may no longer read or answer its session; null when it may. */
export type ClaudeCloudAccountProblem = Extract<
  CloudStartProblem['code'],
  'cloud_account_not_connected' | 'cloud_account_changed'
> | null

export type ClaudeCloudChatProgram = ClaudeCloudProgram & {
  cwd: string
  /** A folder Orca owns, where reads run. */
  readerCwd: string
  model?: string
  effort?: string
  /** What the host checked for this start; null when it checked none. */
  takeStartSource(): CloudStartTicket | null
  /** Asked before each message and each read. */
  accountProblem(): Promise<ClaudeCloudAccountProblem>
}

/** A new session leaves the old one and its place in it behind. The host decides, so words quoted in
 *  the message can't open one. */
function freshSession(input: CloudChatTurnInput): CloudChatTurnInput {
  return {
    ...input,
    threadId: null,
    readTo: null,
    unsettled: false,
    seen: undefined,
    text: input.text.replace(CLOUD_NEW_SESSION_PREFIX, '')
  }
}

class ClaudeCloudTurn {
  private shown = 0
  private taken = false
  /** How the newest row ended a turn; null while Claude works. */
  private over: 'ended' | 'stopped' | null = null
  /** The last `RESULT:` since this message. */
  private result: CloudResultOutcome | null = null
  /** Why the session says it stopped. */
  private reason = ''
  private readonly sentAt = Date.now()
  private newsAt: number | null = null
  private readAt: number | null = null
  private readTo: string | null
  /** This message's row was read before the turn it waits behind had ended. */
  private queued = false
  private reported = ''
  /** The cloud's turn ended with no report: Orca only waits in case it goes on by itself. */
  private idle = false
  /** Tasks that run on after a turn. Each one wakes the session as it ends, with no row of its own. */
  private background: number

  constructor(
    private readonly program: ClaudeCloudChatProgram,
    private readonly input: CloudChatTurnInput,
    private readonly signal: AbortSignal,
    private readonly ticket: CloudStartTicket | null
  ) {
    this.readTo = input.readTo
    this.background = input.seen?.background ?? 0
  }

  /** Takes up a session where it was left: there is no message of this turn's to wait for. */
  private takeUp(): void {
    this.taken = true
    this.newsAt = this.sentAt
    this.over = this.input.seen?.over ?? null
    this.result = this.input.seen?.result ?? null
  }

  async run(): Promise<CloudChatTurnEnd> {
    let sessionId = this.input.threadId
    this.report({ readState: 'working' })
    try {
      // A message that only reads never starts a session, not even as the task of a new one.
      if (!asksToReadOnly(this.input.text)) {
        sessionId = await this.deliver(sessionId)
      } else if (sessionId) {
        this.takeUp()
      } else {
        throw new CloudChatTurnError('failed', 'Orca stopped before Claude named a cloud session.')
      }
    } catch (error) {
      if (!this.signal.aborted) {
        throw error
      }
      if (!sessionId) {
        this.say(
          'Orca stopped before Claude named a cloud session. It may have started anyway, so look on claude.ai/code.'
        )
        return 'stopped'
      }
    }
    return this.follow(sessionId!)
  }

  private async requireAccount(): Promise<void> {
    const problem = await this.program.accountProblem()
    if (!problem) {
      return
    }
    this.report({
      readState: 'unreadable',
      accountProblem: problem,
      ...(this.readAt ? { readAt: this.readAt } : {})
    })
    // Never `signed-out`: that card signs in the computer's default account, not the run's. No
    // account is named either, since a guest reads this chat.
    throw new CloudChatTurnError(
      'unreadable',
      'Orca didn’t read or answer this cloud session: the Claude account it runs on isn’t the one connected now. The session is still in the cloud.'
    )
  }

  private async deliver(threadId: string | null): Promise<string> {
    const { text } = this.input
    const cutOff = new AbortController()
    this.signal.addEventListener('abort', () => setTimeout(() => cutOff.abort(), STOP_GRACE_MS), {
      once: true
    })
    await this.requireAccount()
    if (threadId) {
      try {
        await sendToClaudeCloudSession(this.program, threadId, text, cutOff.signal)
      } catch (error) {
        if (error instanceof Error && saysNoSession(error.message)) {
          this.report({ readState: 'unreadable', sessionMissing: true })
          throw new CloudChatTurnError('unreadable', error.message)
        }
        throw error
      }
      this.input.onSent()
      // Where the session stood before this message: its row may be the first one read.
      this.over = this.input.seen?.over ?? null
      return threadId
    }
    const ticket = this.ticket ?? this.program.takeStartSource()
    if (!ticket) {
      throw new CloudChatTurnError(
        'failed',
        'Orca didn’t check what this session would start from, so it sent nothing. Send the message again.'
      )
    }
    const { copy, briefCommit } = ticket
    const start = (run: CloudStartSource): Promise<string> =>
      this.start(
        claudeCloudGoal(text, run, briefCommit),
        { copyAllowed: run.source === 'copy', accountName: ticket.accountName },
        cutOff.signal
      )
    try {
      return await start({ source: ticket.source, commit: ticket.commit })
    } catch (error) {
      const needsCopy =
        error instanceof CloudChatTurnError && error.code === 'cloud_copy_needs_owner'
      if (!needsCopy) {
        throw error
      }
      if (!copy || cutOff.signal.aborted) {
        noteCopyNeeded(ticket.copyNeededPath)
        throw error
      }
      // Claude Code asked before it started anything. The owner allowed the copy, so the session is
      // told from its first words to hand its work back as a patch.
      // The yes was for one login, and the first start may have taken a while.
      await this.requireAccount()
      return start({ source: 'copy', commit: copy })
    }
  }

  private async start(
    { run, goal }: { run: CloudStartSource; goal: string },
    told: { copyAllowed: boolean; accountName?: string },
    signal: AbortSignal
  ): Promise<string> {
    checkGoal(this.input.text, goal)
    const sessionId = await startClaudeCloudSession({ ...this.program, ...told }, goal, signal)
    this.input.onThread(sessionId, run)
    this.input.onSent()
    return sessionId
  }

  private async follow(sessionId: string): Promise<CloudChatTurnEnd> {
    const url = claudeCloudSessionUrl(sessionId)
    const reader = claudeCloudEventsReader(
      { ...this.program, cwd: this.program.readerCwd },
      this.signal
    )
    const read: typeof reader = async (query) => {
      await this.requireAccount()
      return reader(query)
    }
    let misses = 0
    for (let reads = 0; ; reads += 1) {
      // Only an idle session tells that an unsettled turn is done, so it is read often then.
      const pause =
        this.over && this.input.unsettled && !this.answered()
          ? Math.min(pauseBefore(reads), IDLE_MS / 2)
          : pauseBefore(reads)
      await wait(pause, undefined, { signal: this.signal }).catch(() => undefined)
      let more = true
      while (more && !this.signal.aborted) {
        const news = await readClaudeCloudNews(read, sessionId, this.readTo)
        if (this.signal.aborted) {
          break
        }
        if (news.kind === 'refused') {
          misses += 1
          if (misses >= MAX_MISSES) {
            this.report({
              readState: 'unreadable',
              ...(this.readAt ? { readAt: this.readAt } : {}),
              ...(news.missing ? { sessionMissing: true } : {})
            })
            throw new CloudChatTurnError(
              'unreadable',
              claudeCloudFailure(
                `Orca can’t read this cloud session right now. Claude may still be working: ${url}`,
                news.why
              ).message
            )
          }
          break
        }
        misses = 0
        this.readAt = Date.now()
        news.rows.forEach((row) => this.show(row, url))
        if (news.readTo && news.readTo !== this.readTo) {
          this.readTo = news.readTo
          this.saveRead()
        }
        more = news.more
      }
      if (this.signal.aborted) {
        this.report({})
        // Nothing ran at the last read, so ending the wait, as a new message does, needs no word.
        // The cloud may have gone on since, so the turn stays unsettled.
        if (this.idle) {
          return 'unread'
        }
        // Claude Code has no command that stops a cloud session.
        this.say(`Orca stopped waiting for this reply. Claude may still be working: ${url}`)
        return 'stopped'
      }
      // Only a read that worked says where the session stands.
      if (misses === 0) {
        const end = this.end(url)
        if (end) {
          return end
        }
        this.reportRead()
      }
    }
  }

  /** A `RESULT:` read before this message counts as answered is an earlier message's. */
  private saveRead(): void {
    if (this.readTo) {
      const result = this.answered() ? this.result : null
      this.input.onRead(this.readTo, {
        over: this.over,
        result,
        ...(this.background ? { background: this.background } : {})
      })
    }
  }

  private readState(): NonNullable<CloudReadFacts['readState']> {
    if (!this.over || !this.answered()) {
      return 'working'
    }
    if (this.over === 'stopped') {
      return 'failed'
    }
    if (!this.result) {
      return 'working'
    }
    return this.result === 'question' ? 'waiting' : this.result
  }

  private reportRead(): void {
    const quiet =
      (!this.over || this.background > 0) &&
      this.newsAt !== null &&
      Date.now() - this.newsAt >= QUIET_MS
        ? this.newsAt
        : null
    this.report({ readState: this.readState(), ...(quiet ? { quietSince: quiet } : {}) })
    const idle = this.over === 'ended' && !this.result && this.answered()
    // Said again while it lasts: an Orca that restarted missed the first time.
    if (idle || this.idle) {
      this.idle = idle
      this.input.onIdle(idle)
    }
  }

  private report(facts: CloudReadFacts): void {
    const said = JSON.stringify(facts)
    if (said !== this.reported) {
      this.reported = said
      this.input.onStatus(facts)
    }
  }

  private end(url: string): CloudChatTurnEnd | null {
    if (this.answered()) {
      if (this.over === 'stopped') {
        this.report({ readState: 'failed' })
        throw new CloudChatTurnError(
          saysUsageLimit(this.reason) ? 'usage-limit' : 'failed',
          [`This turn was stopped or failed in the cloud: ${url}`, this.reason]
            .filter(Boolean)
            .join('\n\n')
        )
      }
      if (this.over && this.result) {
        this.saveRead()
        this.report({ readState: this.readState() })
        return 'completed'
      }
      if (this.over && Date.now() - (this.newsAt ?? this.sentAt) >= this.resultWait()) {
        this.report({ readState: 'waiting' })
        return 'completed'
      }
    }
    const silent = this.input.unsettled ? this.newsAt === null : !this.taken
    const isNew = this.input.threadId === null
    if (silent && Date.now() - this.sentAt > (isNew ? UNSTARTED_AFTER_MS : UNREAD_AFTER_MS)) {
      this.report({})
      this.say(
        isNew
          ? `The cloud session exists, but Claude hasn’t started on your message yet: ${url}`
          : `Claude has your message but hasn’t read it yet. If it asked you something, answer that first: ${url}`
      )
      return 'unread'
    }
    return null
  }

  private resultWait(): number {
    return this.background > 0 ? BACKGROUND_WAIT_MS : RESULT_WAIT_MS
  }

  /**
   * Whether the newest row belongs to this message. Claude files a message it gets while it works
   * before rows that were already read, and may then end its earlier turn first. So after an
   * unsettled turn only an idle session tells that it is done.
   */
  private answered(): boolean {
    // A task that ends right after the send wakes the session too, so then it must idle for longer.
    const idle = this.background > 0 ? UNREAD_AFTER_MS : IDLE_MS
    return (
      this.taken ||
      (this.input.unsettled && this.newsAt !== null && Date.now() - this.newsAt >= idle)
    )
  }

  private show(row: ClaudeCloudRow, url: string): void {
    // The cloud closes a turn with this undocumented call: no news for the chat, and no state.
    if (row.kind === 'other' || (row.kind === 'call' && row.tool === 'WrapUp')) {
      return
    }
    this.newsAt = Date.now()
    const wokeItself =
      this.taken && this.over === 'ended' && (row.kind === 'claude' || row.kind === 'call')
    const change = backgroundTaskChange(row) - (wokeItself ? 1 : 0)
    this.background = Math.max(0, this.background + change)
    // All a new session does is about its first message, whose own row Claude may file before events
    // that were already read.
    this.taken ||= this.input.threadId === null
    if (row.kind === 'ended' || row.kind === 'stopped') {
      this.over = row.kind
      this.reason = row.kind === 'stopped' ? row.text : ''
      if (this.queued) {
        // What just ended was the turn this message waited behind.
        this.queued = false
        this.result = null
      }
      return
    }
    if (row.kind === 'person') {
      if (!this.taken && this.isOurs(row.text)) {
        // After an end, Claude was free to take it.
        if (!this.input.unsettled || this.over !== null) {
          this.taken = true
          this.result = null
        } else {
          this.queued = true
        }
      }
    } else if (row.kind === 'claude') {
      this.result = readCloudResultLine(row.text)?.outcome ?? this.result
      this.say(row.cut ? `${row.text}\n\nThe rest of this reply is on ${url}` : row.text)
    } else if (row.kind === 'call') {
      this.input.onTool({ id: this.nextId(), ...claudeCloudTool(row) })
    } else {
      return
    }
    this.over = null
  }

  private isOurs(text: string): boolean {
    return (
      this.input.threadId === null ||
      squeeze(text).startsWith(squeeze(this.input.text).slice(0, MATCHED_CHARS))
    )
  }

  private say(text: string): void {
    if (text) {
      this.input.onMessage({ id: this.nextId(), text })
    }
  }

  private nextId(): string {
    this.shown += 1
    return String(this.shown)
  }
}

export function startClaudeCloudTurn(program: ClaudeCloudChatProgram): StartCloudChatTurn {
  return (input) => {
    const stopping = new AbortController()
    const run = async (): Promise<CloudChatTurnEnd> => {
      const ticket = input.text.includes(CLOUD_NEW_SESSION_PREFIX)
        ? program.takeStartSource()
        : null
      const own = ticket?.fresh ? freshSession(input) : input
      return new ClaudeCloudTurn(program, own, stopping.signal, ticket).run()
    }
    return {
      ended: run(),
      stop: () => stopping.abort()
    }
  }
}
