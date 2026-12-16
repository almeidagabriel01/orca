import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import { CLAUDE_IDLE_RENEWAL_MINUTES_OPTIONS } from '../../../../../../shared/agent-accounts/claude/claude-idle-renewal-interval'
import { Label } from '../../../ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import { translateSearchKeyword, uniqueKeywords } from '../../search/settings-search-keywords'

export function ClaudeIdleRenewalSetting(): React.JSX.Element {
  const t = useTranslate()
  const minutes = useAppStoreKey('claudeIdleRenewalMinutes')
  const setMinutes = appStoreActions.setClaudeIdleRenewalMinutes
  const title = t('accounts.claude.idleRenewal.title', 'Renew idle Claude sign-ins')
  const description = t(
    'accounts.claude.idleRenewal.description',
    'The server that owns your accounts renews a lapsed sign-in nobody is using, so its usage stays current. It sends one short Haiku message per renewal.'
  )
  return (
    <SearchableSetting
      title={title}
      description={description}
      keywords={idleRenewalKeywords()}
      className="flex items-center justify-between gap-4 py-3"
    >
      <div className="min-w-0">
        <Label htmlFor="claude-idle-renewal">{title}</Label>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <Select value={String(minutes)} onValueChange={(value) => setMinutes(Number(value))}>
        <SelectTrigger id="claude-idle-renewal" size="sm" className="shrink-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {CLAUDE_IDLE_RENEWAL_MINUTES_OPTIONS.map((option) => (
            <SelectItem key={option} value={String(option)}>
              {option === 0
                ? t('accounts.claude.idleRenewal.off', 'Off')
                : t('accounts.claude.idleRenewal.every', 'Every {{minutes}} min', {
                    minutes: option
                  })}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SearchableSetting>
  )
}

function idleRenewalKeywords(): string[] {
  return uniqueKeywords([
    ...translateSearchKeyword('settings.forkSearch.kw.claude', 'claude'),
    ...translateSearchKeyword('settings.forkSearch.kw.usage', 'usage'),
    ...translateSearchKeyword('settings.forkSearch.kw.renew', 'renew'),
    ...translateSearchKeyword('settings.forkSearch.kw.refresh', 'refresh'),
    ...translateSearchKeyword('settings.forkSearch.kw.token', 'token'),
    ...translateSearchKeyword('settings.forkSearch.kw.idle', 'idle')
  ])
}
