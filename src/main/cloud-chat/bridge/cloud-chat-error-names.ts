/** `data.errorName` of a refusal the chat may retry: the cloud still works on an earlier turn. */
export const CLOUD_CHAT_BUSY_ERROR_NAME = 'CloudTurnRunning'

/** `data.errorName` of a message the vendor refused because the plan's usage is spent. */
export const CLOUD_CHAT_USAGE_LIMIT_ERROR_NAME = 'CloudUsageLimit'

/** `data.errorName` of a session Orca can't read now, whose own end is unknown. */
export const CLOUD_CHAT_UNREADABLE_ERROR_NAME = 'CloudUnreadable'

/** `_meta` key of a `session_info_update`: whether the running turn only waits. */
export const CLOUD_CHAT_IDLE_META = 'orcaCloudIdle'
