import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { resolveSchedulerSettings } from '../../../../../shared/job-scheduler/job-scheduler-settings'
import {
  DEFAULT_SCHEDULER_SETTINGS,
  type HostId,
  type SchedulerSettings
} from '../../../../../shared/job-scheduler/job-scheduler-types'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import {
  NumberField,
  SettingsRow,
  SettingsSegmentedControl,
  SettingsSwitchRow
} from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { LinesRow, TextRow } from './JobQueueSettingsFields'
import { invalidPatterns, linesToList, pairsToText, parsePairs } from './job-queue-settings-codec'

const GB = 1024 ** 3
const KB = 1024
const SEC = 1000

type Update = (patch: Partial<SchedulerSettings>) => void

export function JobQueueSettingsPane({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const s = resolveSchedulerSettings(settings.jobScheduler)
  const d = DEFAULT_SCHEDULER_SETTINGS
  // Sempre grava o objeto inteiro: a persistência faz merge raso no topo.
  const update: Update = (patch) => {
    void updateSettings({ jobScheduler: { ...s, ...patch } })
  }
  const patternError = (text: string): string | null => {
    const bad = invalidPatterns(linesToList(text))
    return bad.length
      ? t('jobQueue.settings.invalidPattern', 'Invalid pattern: {{value0}}', {
          value0: bad[0]
        })
      : null
  }
  const hostLabel: Record<HostId, string> = {
    vps: t('jobQueue.settings.hostVps', 'VPS'),
    mac: t('jobQueue.settings.hostMac', 'Mac')
  }
  const perHost = (
    key: 'slotsPerHost' | 'memoryReserveBytes',
    label: string,
    description: string,
    unit: number,
    min: number,
    suffix?: string
  ): React.JSX.Element[] =>
    (['vps', 'mac'] as const).map((host) => (
      <NumberField
        key={`${key}-${host}`}
        label={`${label} · ${hostLabel[host]}`}
        description={host === 'vps' ? description : undefined}
        value={s[key][host] / unit}
        min={min}
        step={unit === 1 ? 1 : 0.5}
        integer={unit === 1}
        suffix={suffix}
        onChange={(v) => update({ [key]: { ...s[key], [host]: Math.round(v * unit) } })}
      />
    ))
  const seconds = (
    key:
      | 'minRemainingMs'
      | 'defaultDurationMs'
      | 'macReachTimeoutMs'
      | 'priorityWeight'
      | 'hostSwitchPenaltyMs',
    label: string,
    description: string,
    min: number
  ): React.JSX.Element => (
    <NumberField
      label={label}
      description={description}
      value={s[key] / SEC}
      min={min}
      suffix={t('jobQueue.settings.unitSeconds', 's')}
      onChange={(v) => update({ [key]: Math.round(v * SEC) })}
    />
  )
  const unitDays = t('jobQueue.settings.unitDays', 'days')
  return (
    <div className="space-y-6">
      <SettingsGroup
        title={t('jobQueue.settings.general', 'General')}
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void updateSettings({ jobScheduler: { ...d } })}
          >
            {t('jobQueue.settings.restore', 'Restore defaults')}
          </Button>
        }
      >
        <SettingsSwitchRow
          label={t('jobQueue.settings.enabled', 'Smart queue')}
          description={t(
            'jobQueue.settings.enabledDescription',
            'Orca decides the order and the host of heavy commands, and learns how long each one takes.'
          )}
          checked={s.enabled}
          onChange={() => update({ enabled: !s.enabled })}
        />
        <SettingsSwitchRow
          label={t('jobQueue.settings.offload', 'Offload to the Mac')}
          description={t(
            'jobQueue.settings.offloadDescription',
            'Lets the queue send commands that match the rules below to the Mac when the VPS is busy.'
          )}
          checked={s.offloadEnabled}
          disabled={!s.enabled}
          onChange={() => update({ offloadEnabled: !s.offloadEnabled })}
        />
        {seconds(
          'macReachTimeoutMs',
          t('jobQueue.settings.macTimeout', 'Mac reach timeout'),
          t(
            'jobQueue.settings.macTimeoutDescription',
            'How long to wait for the Mac before planning without it.'
          ),
          0.5
        )}
      </SettingsGroup>

      <SettingsGroup title={t('jobQueue.settings.hostRules', 'Where commands run')}>
        <LinesRow
          label={t('jobQueue.settings.allow', 'Allowed on the Mac')}
          description={t(
            'jobQueue.settings.allowDescription',
            'One pattern (regular expression) per line. A command must match one to go to the Mac. Empty means nothing goes.'
          )}
          value={s.offloadRules.allow.join('\n')}
          validate={patternError}
          onCommit={(text) =>
            update({
              offloadRules: { ...s.offloadRules, allow: linesToList(text) }
            })
          }
        />
        <LinesRow
          label={t('jobQueue.settings.deny', 'Never on the Mac')}
          description={t(
            'jobQueue.settings.denyDescription',
            'One pattern per line. Wins over the allowed list.'
          )}
          value={s.offloadRules.deny.join('\n')}
          validate={patternError}
          onCommit={(text) =>
            update({
              offloadRules: { ...s.offloadRules, deny: linesToList(text) }
            })
          }
        />
        <LinesRow
          label={t('jobQueue.settings.pinned', 'Always on the VPS')}
          description={t(
            'jobQueue.settings.pinnedDescription',
            'One pattern per line. Local Supabase, release builds and measurements stay here by default.'
          )}
          value={s.pinnedToVpsPatterns.join('\n')}
          validate={patternError}
          onCommit={(text) => update({ pinnedToVpsPatterns: linesToList(text) })}
        />
        <LinesRow
          label={t('jobQueue.settings.exclusive', 'Exclusive groups')}
          description={t(
            'jobQueue.settings.exclusiveDescription',
            'One pattern=group per line. Commands in the same group never run together.'
          )}
          placeholder="supabase=supabase-local"
          value={pairsToText(s.exclusiveGroupRules.map((r) => [r.pattern, r.group]))}
          validate={(text) =>
            patternError(
              parsePairs(text)
                .map(([p]) => p)
                .join('\n')
            )
          }
          onCommit={(text) =>
            update({
              exclusiveGroupRules: parsePairs(text).map(([pattern, group]) => ({
                pattern,
                group
              }))
            })
          }
        />
      </SettingsGroup>

      <SettingsGroup title={t('jobQueue.settings.capacity', 'Capacity')}>
        {perHost(
          'slotsPerHost',
          t('jobQueue.settings.slots', 'Slots'),
          t(
            'jobQueue.settings.slotsDescription',
            'Commands that can run at the same time on each host.'
          ),
          1,
          1
        )}
        {perHost(
          'memoryReserveBytes',
          t('jobQueue.settings.reserve', 'Memory reserve'),
          t(
            'jobQueue.settings.reserveDescription',
            'Free memory kept untouched on each host before a command is admitted.'
          ),
          GB,
          0,
          'GB'
        )}
      </SettingsGroup>

      <SettingsGroup title={t('jobQueue.settings.ordering', 'Order')}>
        {seconds(
          'priorityWeight',
          t('jobQueue.settings.priorityWeight', 'Priority weight'),
          t(
            'jobQueue.settings.priorityWeightDescription',
            'How much one priority point is worth, in seconds of waiting.'
          ),
          0
        )}
        <NumberField
          label={t('jobQueue.settings.aging', 'Aging per second')}
          description={t(
            'jobQueue.settings.agingDescription',
            'Priority points a waiting command gains each second, so none starves.'
          )}
          value={s.agingPerMs * SEC}
          min={0}
          step={0.1}
          onChange={(v) => update({ agingPerMs: v / SEC })}
        />
        {seconds(
          'hostSwitchPenaltyMs',
          t('jobQueue.settings.switchPenalty', 'Host switch penalty'),
          t(
            'jobQueue.settings.switchPenaltyDescription',
            'Extra cost, in seconds, for running a command on a different host than usual.'
          ),
          0
        )}
      </SettingsGroup>

      <SettingsGroup title={t('jobQueue.settings.estimates', 'Estimates')}>
        {seconds(
          'defaultDurationMs',
          t('jobQueue.settings.defaultDuration', 'Default duration'),
          t(
            'jobQueue.settings.defaultDurationDescription',
            'Assumed for a command Orca has never seen.'
          ),
          1
        )}
        <NumberField
          label={t('jobQueue.settings.defaultMemory', 'Default memory')}
          value={s.defaultMemoryBytes / GB}
          min={0}
          step={0.5}
          suffix="GB"
          onChange={(v) => update({ defaultMemoryBytes: Math.round(v * GB) })}
        />
        {seconds(
          'minRemainingMs',
          t('jobQueue.settings.minRemaining', 'Minimum time left'),
          t(
            'jobQueue.settings.minRemainingDescription',
            'A running command is never shown with less than this left.'
          ),
          0
        )}
        <LinesRow
          label={t('jobQueue.settings.kindDefaults', 'Default duration by command')}
          description={t(
            'jobQueue.settings.kindDefaultsDescription',
            'One command=seconds per line, used before Orca has learned the real time.'
          )}
          placeholder="pnpm=180"
          value={pairsToText(Object.entries(s.kindDefaultDurationMs).map(([k, v]) => [k, v / SEC]))}
          onCommit={(text) =>
            update({
              kindDefaultDurationMs: Object.fromEntries(
                parsePairs(text)
                  .map(([k, v]) => [k, Math.round(Number(v) * SEC)] as const)
                  .filter(([, ms]) => Number.isFinite(ms) && ms > 0)
              )
            })
          }
        />
        <NumberField
          label={t('jobQueue.settings.mediumSamples', 'Runs for medium confidence')}
          value={s.confidenceMediumSamples}
          min={1}
          integer
          onChange={(v) => update({ confidenceMediumSamples: v })}
        />
        <NumberField
          label={t('jobQueue.settings.highSamples', 'Runs for high confidence')}
          value={s.confidenceHighSamples}
          min={1}
          integer
          onChange={(v) => update({ confidenceHighSamples: v })}
        />
        <NumberField
          label={t('jobQueue.settings.emaAlpha', 'Weight of recent runs')}
          description={t(
            'jobQueue.settings.emaAlphaDescription',
            'From 0.01 to 1. Higher follows the latest runs more closely.'
          )}
          value={s.emaAlpha}
          min={0.01}
          max={1}
          step={0.05}
          onChange={(v) => update({ emaAlpha: v })}
        />
        <SettingsRow
          label={t('jobQueue.settings.percentile', 'Estimate from')}
          description={t(
            'jobQueue.settings.percentileDescription',
            'The typical run, or a slower one to be safe.'
          )}
          control={
            <SettingsSegmentedControl
              value={s.estimatePercentile}
              onChange={(v) => update({ estimatePercentile: v })}
              options={[
                {
                  value: 50,
                  label: t('jobQueue.settings.percentileTypical', 'Typical')
                },
                {
                  value: 90,
                  label: t('jobQueue.settings.percentileSlow', 'Slow (p90)')
                }
              ]}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title={t('jobQueue.settings.history', 'History')}>
        <TextRow
          label={t('jobQueue.settings.historyFile', 'History file')}
          description={t(
            'jobQueue.settings.historyFileDescription',
            'File name used to store learned command durations.'
          )}
          value={s.historyFile}
          placeholder={d.historyFile}
          onCommit={(historyFile) => update({ historyFile })}
        />
        <NumberField
          label={t('jobQueue.settings.historyDays', 'Keep history for')}
          value={s.historyExpireDays}
          min={1}
          integer
          suffix={unitDays}
          onChange={(v) => update({ historyExpireDays: v })}
        />
        <NumberField
          label={t('jobQueue.settings.historyEntries', 'Commands remembered')}
          value={s.historyMaxEntries}
          min={10}
          integer
          onChange={(v) => update({ historyMaxEntries: v })}
        />
        <NumberField
          label={t('jobQueue.settings.historySamples', 'Runs kept per command')}
          value={s.historyMaxSamplesPerSignature}
          min={3}
          integer
          onChange={(v) => update({ historyMaxSamplesPerSignature: v })}
        />
        <NumberField
          label={t('jobQueue.settings.historyBytes', 'History size limit')}
          value={s.historyMaxBytes / KB}
          min={10}
          integer
          suffix="KB"
          onChange={(v) => update({ historyMaxBytes: Math.round(v * KB) })}
        />
      </SettingsGroup>
    </div>
  )
}
