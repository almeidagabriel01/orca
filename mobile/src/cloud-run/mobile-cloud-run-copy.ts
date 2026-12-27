import type { Translate } from '../i18n/mobile-i18n'
import type { MobileNativeChatCardAction } from '../session/native-chat/transcript/kit/MobileNativeChatCardButton'
import type { CloudStartState } from './use-mobile-cloud-run-form'

export type CloudNotice = {
  title: string
  text: string
  /** Nothing gets past it; else it warns. */
  red: boolean
  action?: MobileNativeChatCardAction | null
}

/** What the form says about a start that can't go on, or goes on with less than the person has. */
export function cloudStartNoticeCopy(
  t: Translate,
  state: CloudStartState,
  computer: string,
  actions: { onSignIn?: () => void; onCheckAgain: () => void }
): CloudNotice | null {
  const checkAgain = {
    label: t('cloudRun.form.checkAgain', 'Check again'),
    onPress: actions.onCheckAgain
  }
  if (state.kind === 'failed') {
    return {
      title: t('cloudRun.form.checkFailed', 'Orca couldn’t check Claude Cloud'),
      text: state.message,
      red: true,
      action: checkAgain
    }
  }
  if (state.kind !== 'problem') {
    return null
  }
  const { problem } = state
  const signIn = actions.onSignIn
    ? { label: t('cloudRun.form.signIn', 'Sign in'), onPress: actions.onSignIn }
    : checkAgain
  switch (problem.code) {
    case 'cloud_account_not_connected':
      return {
        title: t('cloudRun.form.notConnected', '{{account}} isn’t connected on {{computer}}', {
          account: problem.account,
          computer
        }),
        text: t(
          'cloudRun.form.notConnectedBody',
          'This project runs on {{account}}. Nothing was created, and Orca won’t use another account. You change the project’s account in Orca on your computer.',
          { account: problem.account }
        ),
        red: true,
        action: signIn
      }
    case 'cloud_account_changed':
    case 'cloud_account_mismatch':
      return {
        title: t('cloudRun.form.accountChanged', '{{account}} has another login on {{computer}}', {
          account: problem.account,
          computer
        }),
        text: t(
          'cloudRun.form.accountChangedBody',
          'Sign in to {{account}} again. Nothing was created, and Orca won’t use another account.',
          { account: problem.account }
        ),
        red: true,
        action: signIn
      }
    case 'cloud_origin_mismatch':
      return {
        title: t('cloudRun.form.otherRemote', 'Cloud can’t start from this repository'),
        text: t(
          'cloudRun.form.otherRemoteBody',
          'Claude Cloud only reads the remote named origin. This branch comes from {{remote}}, so Cloud would start from another repository. Use a clone whose origin is your repository.',
          { remote: problem.remote }
        ),
        red: true
      }
    case 'cloud_commits_not_pushed': {
      const commit = problem.startCommit.slice(0, 7)
      return {
        title:
          problem.commits === 0
            ? t('cloudRun.form.notPushedChanges', 'Uncommitted changes aren’t on GitHub')
            : problem.commits === 1
              ? t('cloudRun.form.notPushed_one', '{{count}} commit isn’t on GitHub', {
                  count: problem.commits
                })
              : t('cloudRun.form.notPushed_other', '{{count}} commits aren’t on GitHub', {
                  count: problem.commits
                }),
        text: t(
          'cloudRun.form.notPushedBody',
          'Cloud starts from {{commit}}, the last commit on GitHub. It won’t see these commits or uncommitted changes. To include them, push the branch first.',
          { commit }
        ),
        red: false,
        action: checkAgain
      }
    }
    case 'cloud_copy_needs_owner':
      return null
  }
}
