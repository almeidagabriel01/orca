// The cloud run's own sheets on New workspace: model, effort, and "may Orca send a copy?".
import { useState } from 'react'
import { Text, View } from 'react-native'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { PickerListDrawer } from '../components/sheets/PickerListDrawer'
import { SheetPrimaryButton } from '../components/sheets/SheetPrimaryButton'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { MobileNativeChatCardButton } from '../session/native-chat/transcript/kit/MobileNativeChatCardButton'
import { spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import type { MobileCloudRunForm } from './use-mobile-cloud-run-form'
import { errorMessage } from '../../../src/shared/errors/error-message'

export function MobileCloudRunDrawers({
  visible,
  view,
  cloud,
  project,
  computer,
  onDone
}: {
  visible: boolean
  view: string
  cloud: MobileCloudRunForm
  project: string
  computer: string
  onDone: () => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const { state, choices } = cloud
  const effort = choices?.effort
  const [answering, setAnswering] = useState(false)
  const [failed, setFailed] = useState('')
  const accountKey =
    state.kind === 'problem' && state.problem.code === 'cloud_copy_needs_owner'
      ? state.problem.accountKey
      : null

  async function answer(value: 'allowed' | 'denied'): Promise<void> {
    if (!accountKey || answering) {
      return
    }
    setAnswering(true)
    setFailed('')
    try {
      await cloud.answerCopy(value, accountKey)
      onDone()
    } catch (error) {
      setFailed(errorMessage(error))
    } finally {
      setAnswering(false)
    }
  }

  return (
    <>
      <PickerListDrawer
        visible={visible && view === 'cloudModel'}
        title={t('cloudRun.form.model', 'Model')}
        items={(choices?.models ?? []).map((model) => ({ id: model.id, label: model.label }))}
        selectedId={choices?.modelId ?? ''}
        onSelect={(item) => cloud.pickModel(item.id)}
        onClose={onDone}
      />
      <PickerListDrawer
        visible={visible && view === 'cloudEffort'}
        title={effort?.option.label ?? ''}
        items={(effort?.option.kind.choices ?? []).map((choice) => ({
          id: choice.value,
          label: choice.label
        }))}
        selectedId={effort?.value ?? ''}
        onSelect={(item) => cloud.pickEffort(item.id)}
        onClose={onDone}
      />
      <BottomDrawer visible={visible && view === 'cloudCopy'} onClose={onDone}>
        <View style={styles.body}>
          <Text accessibilityRole="header" style={styles.title}>
            {t('cloudRun.copy.title', 'Send a copy of {{project}} to Anthropic?', { project })}
          </Text>
          <Text style={styles.lead}>
            {t(
              'cloudRun.copy.lead',
              'This project can’t start from GitHub in the cloud, so Claude Code uploads it from {{computer}}.',
              { computer }
            )}
          </Text>
          <Text style={styles.detail}>
            {t(
              'cloudRun.copy.sent',
              'Sent: the history of every branch, unpushed commits, and uncommitted changes to tracked files. Up to 100 MB.'
            )}
          </Text>
          <Text style={styles.detail}>
            {t(
              'cloudRun.copy.secrets',
              'Secrets already committed go too. Changed files with secret-like names stay here.'
            )}
          </Text>
          <Text style={styles.detail}>
            {t(
              'cloudRun.copy.remembered',
              'Orca remembers this for {{project}}, for you and your bots. Change it in the project’s settings.',
              { project }
            )}
          </Text>
          {failed ? <Text style={styles.lead}>{failed}</Text> : null}
          <SheetPrimaryButton
            label={t('cloudRun.copy.send', 'Send a copy')}
            busy={answering}
            onPress={() => void answer('allowed')}
          />
          <MobileNativeChatCardButton
            shares={false}
            action={{
              label: t('cloudRun.copy.dontSend', 'Don’t send'),
              disabled: answering,
              onPress: () => void answer('denied')
            }}
          />
        </View>
      </BottomDrawer>
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  body: { gap: spacing.md, paddingBottom: spacing.sm },
  title: { fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  lead: { fontSize: 15, color: colors.textPrimary },
  detail: { fontSize: 13, color: colors.textSecondary }
}))
