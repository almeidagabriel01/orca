import type { AgentSessionCloudStatus } from '../../../agent-launch/cloud/cloud-run-contract'
import type { AgentSessionStatusPermissionFields } from '../../options/permissions/agent-session-status-permission-fields'

/** Account fields of an agent session status summary. */
export type AgentSessionStatusAccountFields = {
  /** The account the chat launches on (`isAgentChatAccountChoice`): its own, else its project's
   *  default; absent follows the host's selection. Absent from older hosts. */
  accountChoice?: string
  /** Claude: the account its last child launched on (a managed account's id, else `system`), which
   *  a later selection or default change does not move. Absent from older hosts. */
  launchedAccount?: string
  /** The chat runs a program the host already has, so it needs no Orca-installed runtime.
   *  Absent from older hosts. */
  hostProgram?: true
  /** The chat runs on the host program's own login, which the sign-in method saved in Orca
   *  doesn't change (an Antigravity chat on agy's own home). Absent from older hosts. */
  ownLogin?: true
  /** Only a cloud chat has one. Absent from older hosts. */
  cloud?: AgentSessionCloudStatus
}

/** Permission and account fields a status summary carries. */
export type AgentSessionStatusOptionFields = AgentSessionStatusPermissionFields &
  AgentSessionStatusAccountFields
