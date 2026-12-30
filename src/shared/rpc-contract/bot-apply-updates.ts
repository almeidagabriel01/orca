import { botTidyUp, patchTidyUp } from '../bots/soul-memory/bot-tidy-up'
import {
  botLinearWorkspaces,
  botMemberSource,
  botSlackApps,
  withoutBotMember,
  withSlackMembersTagged
} from '../bot-types'
import { botMembersFullError, planBotMemberAdds } from '../bots/access/bot-member-capacity'
import { botLookAround, patchLookAround } from '../bots/look-around/bot-look-around'
import { withBotCancelledWait } from '../bots/automations/bot-cancelled-waits'
import { withBotOfferAnswer } from '../bots/requests/bot-offer-answers'
import { withUnrecordedBotHomeAgents } from '../bots/chats/bot-home-of'
import type { Bot, BotMember } from '../bot-types'
import type { BotHostUpdates, BotUpdateParams } from './bots-params'

/** Who can ask after the people an update takes off and adds, applied to the list the host has now.
 *  Throws botMembersFullError, saving nothing, when an add would pass a limit. */
export function applyBotMemberUpdates(
  members: readonly BotMember[],
  updates: Pick<BotUpdateParams['updates'], 'removeMember' | 'removeMembers' | 'addMembers'>
): BotMember[] {
  const { removeMember, removeMembers = [], addMembers = [] } = updates
  let next = [...members]
  for (const key of [...(removeMember ? [removeMember] : []), ...removeMembers]) {
    next = withoutBotMember(next, key)
  }
  const plan = planBotMemberAdds(next, addMembers)
  if (!plan.ok) {
    throw botMembersFullError(plan.full)
  }
  return plan.members
}

/** The people but those of `source` in a workspace the bot is no longer in. */
function membersStillIn(
  members: readonly BotMember[],
  source: string,
  workspaceIds: readonly string[]
): BotMember[] {
  const kept = new Set(workspaceIds)
  return members.filter(
    (member) =>
      botMemberSource(member) !== source ||
      member.workspaceId === undefined ||
      kept.has(member.workspaceId)
  )
}

/** A null permission mode clears the override, so the bot's chats follow the native chat default. */
export function applyBotUpdates(bot: Bot, updates: BotHostUpdates): Bot {
  const {
    permissionMode,
    launch,
    agentAccount,
    projectId,
    removeMember,
    removeMembers,
    addMembers,
    lookAround,
    tidyUp,
    offerAnswer,
    cancelledWait,
    lookAtRevision,
    lookAtEpoch,
    codeWork,
    questions,
    ...rest
  } = updates
  const next: Bot = {
    ...bot,
    ...rest,
    ...(codeWork !== undefined ? { codeWork: codeWork ?? undefined } : {}),
    ...(questions !== undefined ? { questions: questions ?? undefined } : {})
  }
  if (projectId === null) {
    delete next.projectId
  } else if (projectId !== undefined) {
    next.projectId = projectId
  }
  if (
    bot.generatedOverMascot &&
    lookAtRevision !== undefined &&
    lookAtEpoch === bot.avatarRevisionEpoch &&
    lookAtRevision === (bot.avatarRevision ?? 0) - 1 &&
    updates.avatar === undefined &&
    (updates.avatarColor !== undefined || updates.avatarOutfit !== undefined)
  ) {
    next.avatar = bot.generatedOverMascot
  }
  if (offerAnswer) {
    next.offerAnswers = withBotOfferAnswer(bot.offerAnswers, offerAnswer)
  }
  if (cancelledWait) {
    next.cancelledWaits = withBotCancelledWait(bot.cancelledWaits, cancelledWait)
  }
  if (lookAround) {
    next.lookAround = patchLookAround(botLookAround(bot), lookAround, Date.now())
  }
  if (tidyUp) {
    next.tidyUp = patchTidyUp(botTidyUp(bot), tidyUp, Date.now())
  }
  next.members = applyBotMemberUpdates(next.members, { removeMember, removeMembers, addMembers })
  // `slack` and `linear` mirror the first of their lists, for readers that know one workspace.
  if (rest.slackApps) {
    next.slack = rest.slackApps[0] ?? null
  } else if (rest.slack !== undefined) {
    next.slackApps = rest.slack ? [rest.slack] : []
  }
  if (next.slackApps) {
    // A workspace's people go with it, so a removed workspace never hands them to another.
    // Untagged people are the first workspace's as it was before this update.
    const first = botSlackApps(bot)[0] ?? botSlackApps(next)[0]
    const tagged = withSlackMembersTagged({
      members: next.members,
      slack: null,
      slackApps: first ? [first] : []
    }).members
    const teamIds = next.slackApps.map((app) => app.teamId)
    next.members = membersStillIn(tagged, 'slack', teamIds)
  }
  if (rest.linearWorkspaces) {
    next.linear = rest.linearWorkspaces[0] ?? null
  } else if (rest.linear !== undefined) {
    next.linearWorkspaces = rest.linear ? [rest.linear] : []
  }
  // People go with their server, company or app, as Slack's go with their workspace.
  if (rest.linearWorkspaces || rest.linear !== undefined) {
    const workspaceIds = botLinearWorkspaces(next).map((workspace) => workspace.workspaceId)
    next.members = membersStillIn(next.members, 'linear', workspaceIds)
  }
  if (rest.github !== undefined) {
    const removedIds = rest.github?.removedInstallationIds ?? []
    next.members = next.members.filter(
      (member) =>
        botMemberSource(member) !== 'github' ||
        (rest.github !== null && !removedIds.includes(member.workspaceId ?? ''))
    )
  }
  if (rest.discordServers) {
    const guildIds = rest.discordServers.map((server) => server.guildId)
    next.members = membersStillIn(next.members, 'discord', guildIds)
  }
  if (next.teamsCompanies) {
    // On every update, as Slack's: an add that lands after a disconnect lets nobody in later.
    const companyIds = next.teamsCompanies.map((company) => company.companyId)
    next.members = membersStillIn(next.members, 'teams', companyIds)
  }
  if (next.pluginAccounts) {
    const accountIds = next.pluginAccounts.map((account) => account.id)
    next.members = membersStillIn(next.members, 'plugin', accountIds)
  }
  if (rest.telegramBots) {
    const telegramBotIds = rest.telegramBots.map((entry) => entry.telegramBotId)
    next.members = membersStillIn(next.members, 'telegram', telegramBotIds)
  }
  if (rest.larkApps) {
    const appIds = rest.larkApps.map((app) => app.appId)
    next.members = membersStillIn(next.members, 'lark', appIds)
  }
  if (permissionMode === null) {
    delete next.permissionMode
  } else if (permissionMode !== undefined) {
    next.permissionMode = permissionMode
  }
  if (launch) {
    next.launch = launch
  } else if (launch === null || (rest.agent !== undefined && rest.agent !== bot.agent)) {
    delete next.launch
  }
  if (agentAccount !== undefined || (rest.agent !== undefined && rest.agent !== bot.agent)) {
    next.agentAccount = agentAccount ?? undefined
  }
  return rest.agent !== undefined && rest.agent !== bot.agent
    ? withUnrecordedBotHomeAgents(next, bot.agent)
    : next
}
