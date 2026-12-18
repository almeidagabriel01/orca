import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { resolveSchedulerSettings } from '../../../../../shared/job-scheduler/job-scheduler-settings'
import {
  overlayPanelSettings,
  panelPatchToParams,
  VPS_HEAVY_PARAMS,
  type ParamGroupId,
  type ParamValue
} from '../../../../../shared/job-scheduler/vps-heavy-params'
import {
  AUTO_MAX_PATHS,
  autoMaxPatchToParams,
  overlayAutoMax
} from '../../../../../shared/job-scheduler/vps-heavy-auto-max'
import {
  DEFAULT_SCHEDULER_SETTINGS,
  type PinnedSignature,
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
import { JobQueueAdvancedRules } from './JobQueueAdvancedRules'
import { JobQueueBrakeGroup } from './JobQueueBrakeGroup'
import { JobQueueCapacityGroup } from './JobQueueCapacityGroup'
import { JobQueueOffloadRows } from './JobQueueOffloadRows'
import { JobQueueParamsGroup, RemoteQueueParams } from './JobQueueParamsGroup'
import { JobQueueLearnedRules } from './JobQueueLearnedRules'
import { JobQueuePinnedSection } from './JobQueuePinnedSection'
import { LinesRow, TextRow } from './JobQueueSettingsFields'
import { pairsToText, parsePairs } from './job-queue-settings-codec'
import { useQueueParams } from './use-queue-params'

const GB = 1024 ** 3
const KB = 1024
const SEC = 1000

type Update = (patch: Partial<SchedulerSettings>) => void

export function JobQueueSettingsPane({
  settings,
  updateSettings,
  initialPinned,
  advancedDefaultOpen,
  initialParams,
  paramsOpenGroups
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => Promise<void>
  initialPinned?: PinnedSignature[]
  advancedDefaultOpen?: boolean
  /** Fixture: valores do native.json sem RPC; com eles o grupo de parâmetros já vem aberto. */
  initialParams?: Record<string, ParamValue>
  paramsOpenGroups?: ParamGroupId[]
}): React.JSX.Element {
  const t = useTranslate()
  const s = resolveSchedulerSettings(settings.jobScheduler)
  const d = DEFAULT_SCHEDULER_SETTINGS
  // Sempre grava o objeto inteiro: a persistência faz merge raso no topo.
  const update: Update = (patch) => {
    void updateSettings({ jobScheduler: { ...s, ...patch } })
  }
  const params = useQueueParams(initialParams)
  // Com vps-heavy, mínimo, máximo, reserva e limiares da VPS moram no native.json (fonte única).
  const shown = params.values
    ? overlayAutoMax(overlayPanelSettings(s, params.values), params.values)
    : s
  const restoreTo = params.values
    ? overlayAutoMax(d, Object.fromEntries(VPS_HEAVY_PARAMS.map((p) => [p.path, p.def])))
    : d
  // Campos que moram no native.json também vão direto para lá: valem na hora, sem esperar o próximo plano.
  const updateMirrored: Update = (patch) => {
    update(patch)
    params.set({
      ...panelPatchToParams(patch),
      ...(params.values ? autoMaxPatchToParams(patch, shown) : {})
    })
  }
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
            onClick={() => {
              void updateSettings({ jobScheduler: { ...d } })
              // Apaga as chaves (não grava os padrões): os do hardware voltam ao automático.
              const paths = [
                ...Object.keys(panelPatchToParams(d)),
                ...(params.values ? AUTO_MAX_PATHS : [])
              ]
              params.set(Object.fromEntries(paths.map((path) => [path, null])))
            }}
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
        <JobQueueOffloadRows />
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

      <JobQueuePinnedSection initialPinned={initialPinned} />

      <JobQueueCapacityGroup settings={shown} onUpdate={updateMirrored} />

      <JobQueueBrakeGroup settings={s} onUpdate={updateMirrored} params={params} />

      <JobQueueLearnedRules />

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
          placeholder={pairsToText([['pnpm', 180]])}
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
      <JobQueueAdvancedRules
        settings={shown}
        defaults={restoreTo}
        onUpdate={updateMirrored}
        defaultOpen={advancedDefaultOpen}
      />

      <JobQueueParamsGroup
        params={params}
        memoryReserveMB={Math.round(s.memoryReserveBytes.vps / 1024 ** 2)}
        defaultOpen={initialParams !== undefined}
        openGroups={paramsOpenGroups}
      />
      {initialParams === undefined ? <RemoteQueueParams /> : null}
    </div>
  )
}
