// What a cloud chat's notices send. The person sees it; the chat's bridge acts on it.

/** Ahead of a task: leaves the chat's session behind and starts a new one on it. */

export const CLOUD_NEW_SESSION_PREFIX = 'Start a new cloud session for this:\n\n'
/** The person's own "Try again": reads the session and sends it nothing, as a restart's message does. */
export const CLOUD_READ_AGAIN_MESSAGE = 'Read this cloud session again without sending it anything.'
