// The New workspace form's rows for a cloud run: agent with model and effort, the account and where it
// came from, and what stops or warns the start.
import { Text, View } from 'react-native'
import { AlertCircle } from 'lucide-react-native'
import { MobileAgentIcon } from '../components/icons/MobileAgentIcon'
import {
  LIST_LEADING_INSET,
  LIST_ROW_PADDING,
  ListGroup,
  ListRow
} from '../components/list/ListGroup'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { MobileNativeChatCard } from '../session/native-chat/transcript/kit/MobileNativeChatCard'
import { CHAT_CARD_ICON } from '../session/native-chat/transcript/kit/mobile-native-chat-card-layout'
import { spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { cloudStartNoticeCopy } from './mobile-cloud-run-copy'
import type { MobileCloudRunForm } from './use-mobile-cloud-run-form'

export type MobileCloudRunFieldsProps = {
  cloud: MobileCloudRunForm
  /** The computer that holds the local copy and talks to the cloud. */
  computer: string
  onOpenModel: () => void
  onOpenEffort: () => void
  /** Absent where the phone can't reach that computer's accounts. */
  onSignIn?: () => void
  onOpenWorkspace: () => void
}

export function MobileCloudRunFields({
  cloud,
  computer,
  onOpenModel,
  onOpenEffort,
  onSignIn,
  onOpenWorkspace
}: MobileCloudRunFieldsProps) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const { state, pending, choices } = cloud
  const problem = state.kind === 'problem' ? state.problem : null
  const account =
    state.kind === 'ok' || (state.kind === 'problem' && state.account) ? state.account : undefined
  const accountLabel =
    account?.label ?? (problem && 'account' in problem ? problem.account : undefined)
  const disconnected =
    problem?.code === 'cloud_account_not_connected' || problem?.code === 'cloud_account_changed'
  const model = choices?.model?.label ?? choices?.modelId
  const effort = choices?.effort
  const effortLabel = effort?.option.kind.choices.find((c) => c.value === effort.value)?.label
  // A model with no default effort of its own leaves the value empty.
  const effortShown = effortLabel ?? (effort?.value || t('bots.settings.modelDefault', 'Default'))
  const agentTitle = t('cloudRun.form.agent', 'Agent')
  const agentValue = ['Claude', model, effortLabel].filter(Boolean).join(' · ')
  const accountTitle = t('cloudRun.form.account', 'Account')
  const notice = pending
    ? {
        title: t(
          'cloudRun.form.chatNotStarted',
          'Workspace {{name}} was created, but the Claude Cloud chat didn’t start',
          { name: pending.created.name }
        ),
        text: pending.error,
        red: true,
        action: {
          label: t('cloudRun.form.openWorkspace', 'Open workspace'),
          onPress: onOpenWorkspace
        }
      }
    : cloudStartNoticeCopy(t, state, computer, { onSignIn, onCheckAgain: cloud.recheck })

  return (
    <>
      <ListGroup style={styles.group} separatorInset={LIST_LEADING_INSET}>
        <ListRow
          key="agent"
          title={agentTitle}
          leading={<MobileAgentIcon agentId="claude" size={20} />}
          value={agentValue}
          picker
          disabled={!choices}
          onPress={onOpenModel}
          accessibilityLabel={`${agentTitle}, ${agentValue}`}
        />
        {effort ? (
          <ListRow
            key="effort"
            title={effort.option.label}
            leading={null}
            value={effortShown}
            picker
            onPress={onOpenEffort}
            accessibilityLabel={`${effort.option.label}, ${effortShown}`}
          />
        ) : null}
        <ListRow
          key="account"
          title={accountTitle}
          leading={disconnected ? <AlertCircle size={18} color={colors.statusRed} /> : null}
          value={accountLabel ?? (state.kind === 'checking' ? '…' : '—')}
          accessibilityLabel={`${accountTitle}, ${accountLabel ?? ''}`}
        />
      </ListGroup>
      {notice ? (
        <View style={styles.notice}>
          <MobileNativeChatCard
            icon={
              <AlertCircle
                size={CHAT_CARD_ICON}
                strokeWidth={2}
                color={notice.red ? colors.statusRed : colors.textMuted}
              />
            }
            title={notice.title}
            text={notice.text}
            later={null}
            actions={[notice.action]}
            // Create stays the main button while a warning doesn't stop it.
            quiet={!notice.red}
            fontScale={1}
          />
        </View>
      ) : null}
      {account ? (
        <Text style={styles.footnote}>
          {account.source === 'chosen'
            ? t('cloudRun.form.accountChosen', 'Runs on {{account}}, chosen for this task', {
                account: account.label
              })
            : account.source === 'project'
              ? t(
                  'cloudRun.form.accountOfProject',
                  'Runs on {{account}}, the default of this project. The task stays on it until the end.',
                  { account: account.label }
                )
              : t(
                  'cloudRun.form.accountActive',
                  'Runs on {{account}}, the active account on {{computer}}. The task stays on it until the end.',
                  { account: account.label, computer }
                )}
        </Text>
      ) : null}
      <Text style={styles.footnote}>
        {t(
          'cloudRun.form.localCopy',
          'Local copy on {{computer}}. Cloud runs without asking for permission.',
          { computer }
        )}
      </Text>
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  group: { marginTop: spacing.lg },
  notice: { marginTop: spacing.lg },
  footnote: {
    fontSize: 13,
    color: colors.textSecondary,
    paddingHorizontal: LIST_ROW_PADDING,
    marginTop: spacing.sm
  }
}))
