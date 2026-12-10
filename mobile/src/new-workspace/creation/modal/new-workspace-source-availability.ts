import type { SmartModeAvailabilityInput } from '../../source-selection/mobile-smart-source-modes'

export function buildSourceAvailability(args: {
  textOnly: boolean
  hasRepo: boolean
  tasksSupported: SmartModeAvailabilityInput['tasksSupported']
  availableProviders: readonly string[]
  jiraConnected: boolean
}): SmartModeAvailabilityInput {
  const { availableProviders: providers } = args
  return {
    textOnly: args.textOnly,
    tasksSupported: args.tasksSupported,
    hasRepo: args.hasRepo,
    githubAvailable: providers.includes('github'),
    gitlabAvailable: providers.includes('gitlab'),
    linearAvailable: providers.includes('linear'),
    jiraAvailable: args.jiraConnected && providers.includes('jira')
  }
}
