import { isCloudChatAgent, type CloudChatAgent } from '#shared/agent-launch/cloud/cloud-chat-agent'

export type CloudChatBridgeProgram = {
  agent: CloudChatAgent
  stateDirectory: string
  /** What the chat picked; empty leaves the vendor's own default. */
  model: string
  effort: string
  /** The vendor's CLI as Orca resolved it. */
  command: string
  prefixArgs: readonly string[]
}

export const cloudChatBridgeArgs = {
  write: (program: CloudChatBridgeProgram): string[] => [
    program.agent,
    program.stateDirectory,
    program.model,
    program.effort,
    program.command,
    ...program.prefixArgs
  ],
  read: ([
    agent = '',
    stateDirectory,
    model = '',
    effort = '',
    command,
    ...prefixArgs
  ]: readonly string[]): CloudChatBridgeProgram => {
    if (!isCloudChatAgent(agent) || !stateDirectory || !command) {
      throw new Error(
        'usage: cloud-chat-bridge-entry <cloud agent> <state directory> <model> <effort> <command> [...arguments]'
      )
    }
    return { agent, stateDirectory, model, effort, command, prefixArgs }
  }
}
