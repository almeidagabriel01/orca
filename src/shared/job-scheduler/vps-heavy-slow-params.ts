import type { ParamDef } from './vps-heavy-param-types'
import { bool, num, text } from './vps-heavy-param-types'

/** Lentidão medida (CPU recebida contra o normal), calma depois do vaivém do freio, aviso de espera e checagem do Mac. */
export const SLOW_PARAMS: ParamDef[] = [
  num(
    'tune.slowRatio',
    0.6,
    'admission',
    'Slow machine: CPU received below',
    'CPU the running jobs receive divided by what their family needs. Below this, with CPU pressure high, no new heavy command starts.',
    { min: 0.1, max: 1, step: 0.05 }
  ),
  num(
    'tune.slowRatioOk',
    0.8,
    'admission',
    'Slow machine: recovered above',
    'Above this ratio (or with CPU pressure low) the machine counts as recovered.',
    { min: 0.1, max: 1, step: 0.05 }
  ),
  num(
    'tune.slowPsi',
    60,
    'admission',
    'Slow machine: CPU pressure from',
    'CPU pressure (PSI some, avg10) that must also be reached for the slowdown to count.',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  num(
    'tune.slowPsiOk',
    40,
    'admission',
    'Slow machine: CPU pressure recovered below',
    'Below this CPU pressure the machine counts as recovered.',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  num(
    'tune.macLoadOk',
    1,
    'admission',
    'Mac: load per core counted as no pressure',
    'Mac has no CPU pressure (PSI). Load per core up to this counts as 0 pressure; between this and the next value it grows linearly. Used by the slow machine, the relief and the learned rules.',
    { min: 0, step: 0.1 }
  ),
  num(
    'tune.macLoadHigh',
    2,
    'admission',
    'Mac: load per core counted as full pressure',
    'Load per core from this on counts as 100% CPU pressure on the Mac.',
    { min: 0.1, step: 0.1 }
  ),
  num(
    'tune.macSlowPace',
    1.5,
    'admission',
    'Mac: slow when jobs run this many times their normal time',
    'On the Mac, the median known heavy job taking longer than this times its usual duration, with low CPU received, also counts as a slow machine.',
    { min: 1, step: 0.1 }
  ),
  num(
    'tune.slowPace',
    1.5,
    'admission',
    'VPS: slow when jobs run this many times their normal time',
    'With a real CPU queue (load and CPU pressure), the median heavy job, or any time-sensitive job, past this times its family p50 duration or normal core-minutes counts as a slow machine.',
    { min: 1, step: 0.1 }
  ),
  num(
    'tune.cpuAvgS',
    120,
    'admission',
    'Real CPU: moving average window',
    'Admission uses the larger of the instant CPU busy (/proc/stat, nice included) and its moving average with this time constant, so a short dip never lets a heavy job into a full machine.',
    { min: 0, step: 10, unit: 's' }
  ),
  num(
    'tune.admitLoadPerCore',
    1,
    'admission',
    'Real CPU queue: load per core from',
    'Load per core at or above this, together with the CPU pressure below, means a real CPU queue: no heavy command starts, not even by the guaranteed minimum.',
    { min: 0.1, step: 0.1 }
  ),
  num(
    'tune.admitPsi',
    40,
    'admission',
    'Real CPU queue: CPU pressure from',
    'CPU pressure (PSI some, avg10) that confirms the real CPU queue together with the load per core.',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  text(
    'tune.sensitiveRx',
    'playwright|\\be2e\\b|maestro|emulator|detox|cypress|fumaca|smoke',
    'admission',
    'Time-sensitive: command pattern',
    'Starting point for time-sensitive jobs (UI tests, emulator, smoke). The rest is learned from core-minute inflation.',
    { regex: true }
  ),
  num(
    'tune.sensitiveInflate',
    3,
    'admission',
    'Time-sensitive: core-minute inflation from',
    'A family whose largest core-minutes reached this times its median counts as time-sensitive (contention made its work grow). While one runs, no heavy command starts if the sum of CPU needs passes the cores.',
    { min: 1, step: 0.1 }
  ),
  num(
    'tune.sensitiveNice',
    5,
    'admission',
    'Time-sensitive: nice',
    'Nice of a time-sensitive job (others use the brake nice): more CPU weight.',
    { min: 0, max: 19, step: 1 }
  ),
  num(
    'tune.slowSustainS',
    60,
    'admission',
    'Slow machine: time to turn on',
    'The slowdown must last this long before new heavy commands wait.',
    { min: 0, step: 10, unit: 's' }
  ),
  num(
    'tune.slowReleaseS',
    120,
    'admission',
    'Slow machine: time to turn off',
    'Recovered for this long before new heavy commands are admitted again.',
    { min: 0, step: 10, unit: 's' }
  ),
  num(
    'tune.slowWindowS',
    180,
    'admission',
    'Slow machine: measuring window',
    'Window over which the CPU received by running jobs is measured.',
    { min: 30, step: 30, unit: 's' }
  ),
  num(
    'tune.slowMinJobs',
    2,
    'admission',
    'Slow machine: jobs needed',
    'Known jobs that must be measured before the signal counts.',
    { min: 1, step: 1 }
  ),
  num(
    'tune.slowMinCpu',
    0.3,
    'admission',
    'Slow machine: smallest normal CPU counted',
    'A family that normally uses less CPU than this (cores) is left out of the measure.',
    { min: 0, step: 0.1 }
  ),
  num(
    'tune.slowKeepJobs',
    2,
    'admission',
    'Slow machine: guaranteed heavy jobs',
    'Heavy jobs the guaranteed minimum covers when the guaranteed cores are 0 (times processes per command). Under it, slowness and the brake calm period never hold a new job.',
    { min: 1, step: 1 }
  ),
  num(
    'tune.cpuPct',
    0.75,
    'admission',
    'CPU a command needs: history percentile',
    'Cores a known command needs come from this percentile of its past runs. The median drops when the machine is crowded and let more jobs in.',
    { min: 0.5, max: 1, step: 0.05 }
  ),
  num(
    'tune.cpuRampS',
    120,
    'admission',
    'Startup CPU reserve time',
    'A heavy command that just started reserves the CPU it is still expected to take (expected minus what it already uses) for this long. 0 turns it off.',
    { min: 0, step: 30, unit: 's' }
  ),
  num(
    'tune.guaranteeCpuPerCore',
    1,
    'admission',
    'Guaranteed jobs: CPU limit per core',
    'The guaranteed minimum of jobs ignores load from outside the queue, but the CPU of the queue itself (measured plus reserved plus the new job) never passes this many cores per core. 0 turns it off.',
    { min: 0, step: 0.05, unit: 'x' }
  ),
  num(
    'tune.unknownCpu',
    1,
    'admission',
    'New command CPU guess',
    'CPU (cores) expected from a command without history until this machine has enough runs of its own.',
    { min: 0.1, step: 0.1 }
  ),
  num(
    'tune.unknownCpuN',
    20,
    'admission',
    'New command guess weight',
    'How many past runs the guess counts for when the history is learned.',
    { min: 0, step: 1 }
  ),
  num(
    'tune.unknownCpuPct',
    0.9,
    'admission',
    'New command CPU percentile',
    'Share of CPU use, among long commands that started without history on this machine, that the estimate must cover (0 to 1).',
    { min: 0.1, max: 1, step: 0.05 }
  ),
  num(
    'tune.unknownCpuMinS',
    180,
    'admission',
    'New command CPU: shortest run counted',
    'Only runs of commands that started without history and lasted this long feed the CPU estimate.',
    { min: 0, step: 30, unit: 's' }
  ),
  num(
    'tune.flapWindowS',
    1800,
    'brake',
    'Brake flapping window',
    'Counts how many times the brake turned on within this window.',
    { min: 60, step: 60, unit: 's' }
  ),
  num(
    'tune.flapMinOvers',
    2,
    'brake',
    'Brake turn-ons that start a calm period',
    'From this many turn-ons inside the window, admission waits for calm after the brake releases.',
    { min: 1, step: 1 }
  ),
  num(
    'tune.flapHoldS',
    60,
    'brake',
    'First calm period',
    'Calm after the first repeat; it doubles with each extra turn-on.',
    { min: 0, step: 10, unit: 's' }
  ),
  num(
    'tune.flapHoldMaxS',
    600,
    'brake',
    'Longest calm period',
    'The calm period never grows past this.',
    { min: 0, step: 30, unit: 's' }
  ),
  num(
    'tune.waitNoticeS',
    900,
    'admission',
    'Long wait notice',
    'A job waiting this long gets one notice with the reason and what is missing, and another only if the reason changes. 0 turns it off.',
    { min: 0, step: 60, unit: 's' }
  ),
  num(
    'tune.reliefAfterS',
    120,
    'admission',
    'Relief: after slowdown for',
    'With the slowdown on this long, the heavy command that entered last gets less CPU (nice 19), without being killed or frozen.',
    { min: 0, step: 30, unit: 's' }
  ),
  num(
    'tune.reliefGapS',
    120,
    'admission',
    'Relief: one more every',
    'While the slowdown lasts, one more heavy command gets less CPU every this many seconds, at most half of them.',
    { min: 30, step: 30, unit: 's' }
  ),
  num(
    'tune.ruleTtlH',
    168,
    'admission',
    'Learned rules: lifetime',
    'A learned rule that did not repeat for this many hours is ignored and dropped on the next write.',
    { min: 1, step: 12, unit: 'h' }
  ),
  num(
    'tune.ruleMinHits',
    2,
    'admission',
    'Learned rules: occurrences to apply',
    'A rule only holds new heavy commands after it was learned this many times. One bad moment is not a rule.',
    { min: 1, step: 1 }
  ),
  bool(
    'macCheck',
    true,
    'mac',
    'Check the Mac before sending',
    'Before preparing and before starting a job on the Mac, check its locks, simulator or emulator, brake and free memory, whatever the command. Busy: the job stays on the VPS.'
  )
]
