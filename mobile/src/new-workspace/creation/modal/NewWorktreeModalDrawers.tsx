import { getRepoExecutionHostId } from '#shared/execution-host/execution-host'
import { Cloud } from 'lucide-react-native'
import { useMobileColors } from '../../../theme/use-mobile-color-scheme'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import type {
  SmartModeAvailabilityInput,
  SourcePage
} from '../../source-selection/mobile-smart-source-modes'
import type { PasteRepoCandidate } from '../../source-selection/smart-source-paste-intent'
import type { useMobileComposerSource } from '../../source-selection/use-mobile-composer-source'
import { HostKindIcon } from '../../../components/icons/HostKindIcon'
import type { MobileWorkspaceRepo } from '../forms/new-worktree-modal-types'
import {
  CLOUD_RUN_TARGET_ID,
  type NewWorkspaceRunTargetOption
} from '../../source-selection/presentation/new-workspace-project-targets'
import { PickerListDrawer } from '../../../components/sheets/PickerListDrawer'
import {
  OrcaHookTrustDrawer,
  type OrcaHookTrustPrompt
} from '../../../components/hook-trust/OrcaHookTrustDrawer'
import { SmartWorkspaceSourceDrawer } from '../../source-selection/presentation/SmartWorkspaceSourceDrawer'
import type { JiraSite, JiraSiteSelection } from '#shared/jira/jira-types'
import type { NewWorktreeDrawerView } from './use-new-worktree-drawer-navigation'

type Composer = ReturnType<typeof useMobileComposerSource>

/** A host's row, or the cloud's, which names no repo of its own. */
type RunTargetRow = { id: string; label: string; detail?: string } & Partial<
  Pick<NewWorkspaceRunTargetOption<MobileWorkspaceRepo>, 'hostId' | 'repo'>
>

export function NewWorktreeModalDrawers(props: {
  visible: boolean
  drawerView: NewWorktreeDrawerView
  client: Parameters<typeof SmartWorkspaceSourceDrawer>[0]['client']
  composer: Composer
  sourceAvailability: SmartModeAvailabilityInput
  sourcePage: SourcePage | undefined
  selectedRepo: MobileWorkspaceRepo | null
  /** The picked repo's host's repos: a source can switch repos only within that host. */
  repos: MobileWorkspaceRepo[]
  pasteRepos: PasteRepoCandidate[]
  linearWorkspaceId: string | null
  jiraSiteId: JiraSiteSelection | null
  jiraSites: readonly JiraSite[]
  sshReady: boolean
  runTargetPickerItems: NewWorkspaceRunTargetOption<MobileWorkspaceRepo>[]
  /** "Claude Cloud" under the hosts; null where it can't be offered. */
  cloudRunTarget: { selected: boolean; computer: string; onSelect: () => void } | null
  setupTrustPrompt: OrcaHookTrustPrompt | null
  creating: boolean
  onSourceRepoChange: (repo: MobileWorkspaceRepo) => void
  onRepoChange: (repo: MobileWorkspaceRepo) => void
  onRunTargetChange?: (repo: MobileWorkspaceRepo) => void
  onTransitionToForm: () => void
  /** Back to where the source search was opened: the box, or the settings sheet. */
  onCloseSource: (picked?: 'name' | 'source') => void
  onApproveSetupTrust: (alwaysTrust: boolean) => void
  onSkipSetupTrust: () => void
  onCloseSetupTrust: () => void
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const cloudItems: RunTargetRow[] = props.cloudRunTarget
    ? [
        {
          id: CLOUD_RUN_TARGET_ID,
          label: 'Claude Cloud',
          detail: t('cloudRun.form.localCopyOn', 'Local copy on {{computer}}', {
            computer: props.cloudRunTarget.computer
          })
        }
      ]
    : []
  return (
    <>
      <SmartWorkspaceSourceDrawer
        visible={props.visible && props.drawerView === 'source'}
        client={props.client}
        composer={props.composer}
        availability={props.sourceAvailability}
        page={props.sourcePage}
        repoId={props.selectedRepo?.id ?? null}
        repos={props.pasteRepos}
        linearWorkspaceId={props.linearWorkspaceId}
        jiraSiteId={props.jiraSiteId}
        jiraSites={props.jiraSites}
        sshReady={props.sshReady}
        onRepoChange={(repoId) => {
          const nextRepo = props.repos.find((repo) => repo.id === repoId)
          if (nextRepo) {
            props.onSourceRepoChange(nextRepo)
          }
        }}
        onClose={props.onCloseSource}
      />

      <PickerListDrawer
        visible={props.visible && props.drawerView === 'runTarget'}
        title={t('components.newWorktreeModalDrawers.runOn', 'Run on')}
        items={[...props.runTargetPickerItems, ...cloudItems] satisfies RunTargetRow[]}
        selectedId={
          props.cloudRunTarget?.selected
            ? CLOUD_RUN_TARGET_ID
            : props.selectedRepo
              ? getRepoExecutionHostId(props.selectedRepo)
              : ''
        }
        onSelect={(item) =>
          item.repo
            ? (props.onRunTargetChange ?? props.onRepoChange)(item.repo)
            : props.cloudRunTarget?.onSelect()
        }
        onClose={props.onTransitionToForm}
        renderIcon={(item) =>
          item.hostId ? (
            <HostKindIcon hostId={item.hostId} size={18} />
          ) : (
            <Cloud size={18} color={colors.textMuted} />
          )
        }
        footnote={
          cloudItems.length > 0
            ? t(
                'cloudRun.form.runOnFootnote',
                'Claude works on Anthropic’s servers, without asking for permission.'
              )
            : undefined
        }
      />

      <OrcaHookTrustDrawer
        visible={props.visible && props.drawerView === 'trust' && props.setupTrustPrompt != null}
        prompt={props.setupTrustPrompt}
        busy={props.creating}
        holdWhileBusy
        onRunOnce={() => props.onApproveSetupTrust(false)}
        onAlwaysTrust={() => props.onApproveSetupTrust(true)}
        onDontRun={props.onSkipSetupTrust}
        onClose={props.onCloseSetupTrust}
      />
    </>
  )
}
