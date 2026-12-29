import { useMemo } from 'react'
import { isMobileTuiAgentEnabled } from '../../../agents/mobile-tui-agents'
import { useMobileCloudRunForm } from '../../../cloud-run/use-mobile-cloud-run-form'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import { isSameMobileWorkspaceRepo } from '../../../worktree/repositories/new-workspace-dialog-repo-selection'
import {
  buildNewWorkspaceRunTargetOptions,
  cloudRunBridge
} from '../../source-selection/presentation/new-workspace-project-targets'
import type { MobileWorkspaceRepo, NewWorktreeModalProps } from '../forms/new-worktree-modal-types'
import { composerCreateRepoId, composerSetupHooksCreateSource } from '../source-workspace-create'
import type { useLauncherTarget } from './use-launcher-target'

/** "Claude Cloud" in the launcher: whether it is offered, the computer its local copy lives on, and the pick. */
export function useLauncherCloudRun(
  props: Pick<NewWorktreeModalProps, 'hostId' | 'hostLabelById' | 'folderLaunch'>,
  repos: readonly MobileWorkspaceRepo[],
  selectedRepo: MobileWorkspaceRepo | null,
  target: ReturnType<typeof useLauncherTarget>
) {
  const t = useMobileTranslation()
  const { hostId, hostLabelById, folderLaunch } = props
  const { addProject, catalog, composer, execution, formHost, launcher, runtime } = target
  const { groupPick } = addProject
  const { repoRuntime, hostPlatform, setupScript } = execution
  const { bots, placement } = launcher
  const runTargets = useMemo(
    () => buildNewWorkspaceRunTargetOptions(repos, selectedRepo, t, hostPlatform, hostLabelById),
    [hostLabelById, hostPlatform, repos, selectedRepo, t]
  )
  // Offered for a project on a computer that runs Orca and knows cloud runs; never in a folder or group.
  const bridge = cloudRunBridge(runTargets, selectedRepo)
  const source = composer.createSelection
  // A bot, or a workspace that is there, runs where it is.
  const startsNew =
    !bots.recipient && !bots.missing && !bots.awaiting && !placement.place && !placement.missing
  const cloud = useMobileCloudRunForm({
    client: formHost.client,
    hostId,
    available:
      repoRuntime.cloudRunsSupported &&
      !groupPick.selected &&
      groupPick.pickedName == null &&
      !folderLaunch &&
      target.selectedRepoIsGit &&
      bridge != null &&
      isMobileTuiAgentEnabled('claude', runtime.runtimeSettings?.disabledTuiAgents),
    target:
      startsNew && selectedRepo && !selectedRepo.connectionId
        ? {
            repoId: composerCreateRepoId(source, selectedRepo.id),
            baseBranch: source ? composerSetupHooksCreateSource(source).baseBranch : undefined
          }
        : null,
    projectKey: catalog.projectKey,
    hostCapabilities: repoRuntime.hostCapabilities
  })
  return {
    cloud,
    bridge,
    pick: () => {
      placement.choose(null)
      if (bridge && selectedRepo && !isSameMobileWorkspaceRepo(bridge.repo, selectedRepo)) {
        target.selectRepo(bridge.repo, true)
      }
      cloud.setOn(true)
    },
    // Setup readies this computer, not the cloud: off there until switched on.
    setupScript: cloud.on
      ? {
          ...setupScript,
          setupRunPolicy: 'skip-by-default' as const,
          runSetup: cloud.runSetup,
          setRunSetup: cloud.setRunSetup
        }
      : setupScript
  }
}
