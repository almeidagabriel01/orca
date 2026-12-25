/** A confirmed rewind whose reset has not reached this view's history yet. */
export type AwaitedRewindReset = {
  chat: string
  epoch: string
  sequence?: number
  /** Absolute, so a view released and shown again never restarts the wait. */
  deadline: number
  isCurrent: () => boolean
}
