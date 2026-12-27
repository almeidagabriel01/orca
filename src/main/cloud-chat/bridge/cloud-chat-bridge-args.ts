import { isCloudChatAgent, type CloudChatAgent } from '#shared/agent-launch/cloud/cloud-chat-agent'

/** What the bridge needs from the chat's record. It shows in the process list: never an account. */
export type CloudChatBridgeChat = {
  /** What the chat picked for a new conversation; absent leaves the vendor's own default. */
  model?: string
  effort?: string
  /** The file with what the host checked for the next session; see `cloud-chat-start-source`. */
  startSourcePath: string
}

export type CloudChatBridgeProgram = {
  agent: CloudChatAgent
  stateDirectory: string
  chat: CloudChatBridgeChat
  /** The vendor's CLI as Orca resolved it. */
  command: string
  prefixArgs: readonly string[]
}

export const cloudChatBridgeArgs = {
  write: ({
    agent,
    stateDirectory,
    chat,
    command,
    prefixArgs
  }: CloudChatBridgeProgram): string[] => [
    agent,
    stateDirectory,
    JSON.stringify(chat),
    command,
    ...prefixArgs
  ],
  read: ([
    agent = '',
    stateDirectory,
    chat,
    command,
    ...prefixArgs
  ]: readonly string[]): CloudChatBridgeProgram => {
    if (!isCloudChatAgent(agent) || !stateDirectory || !chat || !command) {
      throw new Error(
        'usage: cloud-chat-bridge-entry <cloud agent> <state directory> <chat JSON> <command> [...arguments]'
      )
    }
    return { agent, stateDirectory, chat: JSON.parse(chat), command, prefixArgs }
  }
}
