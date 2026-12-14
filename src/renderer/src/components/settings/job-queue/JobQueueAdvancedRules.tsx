import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { SchedulerSettings } from '../../../../../shared/job-scheduler/job-scheduler-types'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { JobQueueExecutionRules } from './JobQueueExecutionRules'
import { JobQueuePriorityRules } from './JobQueuePriorityRules'
import { LinesRow } from './JobQueueSettingsFields'
import { invalidPatterns, linesToList, pairsToText, parsePairs } from './job-queue-settings-codec'

/** Collapsible optional rule overrides: empty by default because the queue learns on its own. */
export function JobQueueAdvancedRules({
  settings,
  defaults,
  onUpdate,
  defaultOpen = false
}: {
  settings: SchedulerSettings
  /** Padrões do "Restaurar" (com vps-heavy, os do script nos campos que moram no native.json). */
  defaults?: SchedulerSettings
  onUpdate: (patch: Partial<SchedulerSettings>) => void
  defaultOpen?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(defaultOpen)
  const patternError = (text: string): string | null => {
    const bad = invalidPatterns(linesToList(text))
    return bad.length
      ? t('jobQueue.settings.invalidPattern', 'Invalid pattern: {{value0}}', { value0: bad[0] })
      : null
  }
  const hasRules =
    settings.offloadRules.allow.length > 0 ||
    settings.offloadRules.deny.length > 0 ||
    settings.pinnedToVpsPatterns.length > 0 ||
    settings.exclusiveGroupRules.length > 0

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        data-job-queue-advanced-toggle
        className="flex w-full items-center gap-1.5 rounded-md py-1 text-left text-sm font-medium text-foreground hover:text-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {open ? (
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        ) : (
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <span>{t('jobQueue.settings.advancedTitle', 'Advanced (optional)')}</span>
        {hasRules && (
          <span className="ml-1 rounded-sm border border-border px-1.5 text-2xs font-normal text-muted-foreground">
            {t('jobQueue.settings.advancedActive', 'custom rules')}
          </span>
        )}
      </button>
      <p className="text-xs text-muted-foreground">
        {t(
          'jobQueue.settings.advancedDescription',
          'The queue learns on its own what runs well on the Mac. Rules here are optional and only override what was learned.'
        )}
      </p>
      {open && (
        <JobQueuePriorityRules settings={settings} defaults={defaults} onUpdate={onUpdate} />
      )}
      {open && <JobQueueExecutionRules settings={settings} onUpdate={onUpdate} />}
      {open && (
        <SettingsGroup title={t('jobQueue.settings.hostRules', 'Where commands run')}>
          <LinesRow
            label={t('jobQueue.settings.allow', 'Allowed on the Mac')}
            description={t(
              'jobQueue.settings.allowDescription',
              'One pattern (regular expression) per line. Optional override; leave empty to let the queue learn.'
            )}
            value={settings.offloadRules.allow.join('\n')}
            validate={patternError}
            onCommit={(text) =>
              onUpdate({
                offloadRules: { ...settings.offloadRules, allow: linesToList(text) }
              })
            }
          />
          <LinesRow
            label={t('jobQueue.settings.deny', 'Never on the Mac')}
            description={t(
              'jobQueue.settings.denyDescription',
              'One pattern per line. Wins over the allowed list and over learned history.'
            )}
            value={settings.offloadRules.deny.join('\n')}
            validate={patternError}
            onCommit={(text) =>
              onUpdate({
                offloadRules: { ...settings.offloadRules, deny: linesToList(text) }
              })
            }
          />
          <LinesRow
            label={t('jobQueue.settings.pinned', 'Always on the VPS')}
            description={t(
              'jobQueue.settings.pinnedDescription',
              'One pattern per line. Forces matching commands to stay on the VPS.'
            )}
            value={settings.pinnedToVpsPatterns.join('\n')}
            validate={patternError}
            onCommit={(text) => onUpdate({ pinnedToVpsPatterns: linesToList(text) })}
          />
          <LinesRow
            label={t('jobQueue.settings.exclusive', 'Exclusive groups')}
            description={t(
              'jobQueue.settings.exclusiveDescription',
              'One pattern=group per line. Commands in the same group never run together.'
            )}
            placeholder={pairsToText([['supabase', 'supabase-local']])}
            value={pairsToText(settings.exclusiveGroupRules.map((r) => [r.pattern, r.group]))}
            validate={(text) =>
              patternError(
                parsePairs(text)
                  .map(([p]) => p)
                  .join('\n')
              )
            }
            onCommit={(text) =>
              onUpdate({
                exclusiveGroupRules: parsePairs(text).map(([pattern, group]) => ({
                  pattern,
                  group
                }))
              })
            }
          />
        </SettingsGroup>
      )}
    </div>
  )
}
