import type { ParamDef } from './vps-heavy-param-types'
import { bool, num } from './vps-heavy-param-types'

/** Lentidão medida (CPU recebida contra o normal), calma depois do vaivém do freio, aviso de espera e checagem do Mac. */
export const SLOW_PARAMS: ParamDef[] = [
  num(
    'tune.slowRatio',
    0.5,
    'admission',
    'Slow machine: CPU received below',
    'CPU the running jobs receive divided by what their family normally uses. Below this, with CPU pressure high, no new heavy command starts.',
    { min: 0.1, max: 1, step: 0.05 }
  ),
  num(
    'tune.slowRatioOk',
    0.7,
    'admission',
    'Slow machine: recovered above',
    'Above this ratio (or with CPU pressure low) the machine counts as recovered.',
    { min: 0.1, max: 1, step: 0.05 }
  ),
  num(
    'tune.slowPsi',
    80,
    'admission',
    'Slow machine: CPU pressure from',
    'CPU pressure (PSI some, avg10) that must also be reached for the slowdown to count.',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  num(
    'tune.slowPsiOk',
    60,
    'admission',
    'Slow machine: CPU pressure recovered below',
    'Below this CPU pressure the machine counts as recovered.',
    { min: 0, max: 100, step: 5, unit: '%' }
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
    'With this few heavy jobs running, slowness and the brake calm period never hold a new one. Short known commands always pass.',
    { min: 1, step: 1 }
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
  bool(
    'macCheck',
    true,
    'mac',
    'Check the Mac before sending',
    'Before preparing and before starting a job on the Mac, check its locks, simulator or emulator, brake and free memory, whatever the command. Busy: the job stays on the VPS.'
  )
]
