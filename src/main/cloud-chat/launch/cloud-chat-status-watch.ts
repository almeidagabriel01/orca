import type { AgentSessionCloudStatus } from '#shared/agent-launch/cloud/cloud-run-contract'

export type CloudChatStatusFacts = Omit<AgentSessionCloudStatus, 'account'>

/** A quiet session writes nothing to its chat, so one that is working is looked at again. */
const RECHECK_MS = 60_000

/**
 * What each cloud chat's status says about the reading, as its bridge last wrote it down. A status is
 * built without waiting, so this keeps the last answer and publishes again when the file changed.
 */
export class CloudChatStatusWatch {
  private readonly facts = new Map<string, CloudChatStatusFacts>()
  private readonly timers = new Map<string, NodeJS.Timeout>()

  constructor(
    private readonly read: ((sessionId: string) => Promise<CloudChatStatusFacts>) | undefined,
    private readonly changed: (sessionId: string) => void
  ) {}

  of(sessionId: string): CloudChatStatusFacts | undefined {
    return this.facts.get(sessionId)
  }

  /** `busy`: the chat's turn runs, so its file may be about to change. */
  refresh(sessionId: string, busy: boolean): void {
    void this.read?.(sessionId).then(
      (next) => {
        clearTimeout(this.timers.get(sessionId))
        if (JSON.stringify(next) !== JSON.stringify(this.facts.get(sessionId) ?? {})) {
          this.facts.set(sessionId, next)
          this.changed(sessionId)
        } else if (busy || next.readState === 'working') {
          this.timers.set(
            sessionId,
            setTimeout(() => this.refresh(sessionId, busy), RECHECK_MS).unref()
          )
        }
      },
      (error: unknown) => console.warn('[cloud-chat] could not refresh a chat status', error)
    )
  }

  forget(sessionId: string): void {
    clearTimeout(this.timers.get(sessionId))
    this.timers.delete(sessionId)
    this.facts.delete(sessionId)
  }
}
