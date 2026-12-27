// Above the composer of a cloud chat: what runs, how it stands, the session's page and its result.
import { Pressable, Text, View } from 'react-native'
import { Cloud, Download, ExternalLink, type LucideIcon } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { chatCardSurface } from '../session/native-chat/transcript/kit/mobile-native-chat-card-layout'
import { pressedStyle, radii, spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

export function MobileCloudChatBar({
  detail,
  onOpen,
  onBring,
  bringDisabled
}: {
  /** Model, effort and state, as far as they are known. */
  detail: string
  onOpen: () => void
  onBring: () => void
  bringDisabled: boolean
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const button = (label: string, Icon: LucideIcon, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={{ top: 2, bottom: 2 }}
      style={({ pressed }) => [styles.button, disabled && styles.disabled, pressed && pressedStyle]}
    >
      <Icon size={16} strokeWidth={2} color={colors.textPrimary} />
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  )
  return (
    <View style={styles.bar}>
      <View style={styles.head}>
        <Cloud size={16} strokeWidth={2} color={colors.textMuted} />
        <Text style={styles.name}>Claude Cloud</Text>
        <Text style={styles.detail} numberOfLines={1}>
          {detail}
        </Text>
      </View>
      <View style={styles.actions}>
        {button('claude.ai/code', ExternalLink, onOpen)}
        {button(t('cloudRun.result.bring', 'Bring result'), Download, onBring, bringDisabled)}
      </View>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  bar: {
    ...chatCardSurface(colors),
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  detail: { flex: 1, fontSize: 13, color: colors.textMuted },
  actions: { flexDirection: 'row', gap: spacing.sm },
  button: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  disabled: { opacity: 0.4 },
  buttonText: { fontSize: 14, color: colors.textPrimary }
}))
