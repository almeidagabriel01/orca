import { type ParamDef, bool, num, text } from './vps-heavy-param-types'

/** Medição por evidência, aprendizado por família e detector de fila ociosa. */
export const MEASURE_PARAMS: ParamDef[] = [
  text(
    'tune.measureRx',
    'perf/medir|chrom\\S*.*--headless|headless_shell|chrome-headless-shell|(?:^|/)(?:lighthouse|lhci)(?:\\s|$)|node_modules/(?:\\.bin/)?(?:lighthouse|@lhci)|\\blhci\\b',
    'admission',
    'Measurement processes (regex)',
    'Processes that prove a real measurement is running. A command that only matches the measurement pattern holds the queue just while one of these is alive.',
    { regex: true }
  ),
  num(
    'tune.measureGraceS',
    60,
    'admission',
    'Measurement idle grace',
    'A job that is exclusive only by its text lets others start after this long without a measurement process.',
    { min: 0, step: 10, unit: 's' }
  ),
  num(
    'tune.measureProveIdleS',
    300,
    'admission',
    'Measurement hold idle proof',
    'A measurement hold releases the queue only after it measured, then stayed without a measurement process and without CPU for this long.',
    { min: 0, step: 30, unit: 's' }
  ),
  num(
    'tune.measureFreshS',
    20,
    'admission',
    'Measurement reading freshness',
    'A reading older than this proves nothing, so the measurement keeps holding the queue.',
    { min: 2, step: 1, unit: 's' }
  ),
  bool(
    'tune.measureLearn',
    true,
    'learning',
    'Learn commands that never measure',
    'On: a text-only measurement that ended without measuring, or opened its own measurement hold, runs as a normal job next time.'
  ),
  num(
    'tune.measureLearnKeep',
    500,
    'learning',
    'Learned families kept',
    'Most learned command families kept; the oldest go first.',
    { min: 1, step: 50 }
  ),
  num(
    'tune.measureLinkS',
    900,
    'learning',
    'Hold link window',
    'A measurement hold opened this soon after a job in the same folder teaches that job family.',
    { min: 0, step: 60, unit: 's' }
  ),
  bool(
    'tune.measurePauseEntrants',
    true,
    'admission',
    'Freeze jobs that started during a release',
    'On: when a measurement starts after the queue was released, the jobs that entered meanwhile are frozen until it ends.'
  ),
  num(
    'tune.idleCaseS',
    600,
    'admission',
    'Idle queue case after',
    'A job that waits this long for a non-resource reason while memory and CPU are free is recorded and reported once.',
    { min: 60, step: 60, unit: 's' }
  ),
  num(
    'tune.idleCaseFreeMB',
    4096,
    'admission',
    'Idle case free memory',
    'Free memory needed to count a wait as idle.',
    { min: 0, step: 512, unit: 'MB' }
  ),
  num(
    'tune.idleCaseCpuShare',
    0.6,
    'admission',
    'Idle case busy CPU share',
    'Busy CPU, as a share of the cores, below which a wait counts as idle.',
    { min: 0.05, max: 1, step: 0.05 }
  ),
  num('tune.idleCasesKeep', 200, 'logs', 'Idle cases kept', 'Lines kept in the idle case log.', {
    min: 10,
    step: 50
  }),
  num(
    'tune.measurePauseMaxS',
    1800,
    'admission',
    'Freeze limit',
    'Longest time the jobs frozen by a measurement stay frozen.',
    { min: 60, step: 60, unit: 's' }
  ),
  num(
    'tune.measureSampleS',
    2,
    'admission',
    'Measurement sampling interval',
    'A measurement-by-text job is sampled this often.',
    { min: 1, step: 1, unit: 's' }
  ),
  num(
    'tune.idleCaseTickS',
    5,
    'admission',
    'Idle case scan interval',
    'Seconds between scans of the queue for idle cases.',
    { min: 1, step: 1, unit: 's' }
  ),
  num(
    'tune.idleCaseFreshS',
    60,
    'admission',
    'Idle case freshness',
    'The queue listing shows idle cases only if scanned within this many seconds.',
    { min: 5, step: 5, unit: 's' }
  ),
  num(
    'tune.strictWaitS',
    1200,
    'admission',
    'Measurement wait limit',
    'A measurement that waits longer than this stops the queue from admitting new heavy jobs until it runs. 0 turns it off.',
    { min: 0, step: 60, unit: 's' }
  ),
  bool(
    'tune.measureReserve',
    true,
    'learning',
    'Reserve cores for measurements',
    'On: a measurement by text gets its own cores and the queue keeps running on the rest. Off, or where it cannot reserve, the queue holds like before.'
  ),
  num(
    'tune.measureCpuShare',
    0.5,
    'admission',
    'Share of cores for measurements',
    'Fraction of the cores kept for a running measurement (whole physical cores).',
    { min: 0.1, max: 0.9, step: 0.05 }
  ),
  text(
    'tune.measureReserveUnits',
    'user.slice actions.runner* docker.service containerd.service',
    'admission',
    'Units confined to the remaining cores',
    'systemd units pushed to the cores left over while a measurement runs. Wildcards work.'
  ),
  text(
    'tune.measureReserveSudo',
    'sudo -n',
    'admission',
    'Prefix for systemctl',
    'Command placed before systemctl to change the cores of the units. Empty runs it as is.'
  ),
  text(
    'tune.measureReserveDocker',
    'docker',
    'admission',
    'Docker command',
    'Command used to pin containers to cores (docker update --cpuset-cpus).'
  ),
  text(
    'tune.measureReserveTaskset',
    'taskset',
    'admission',
    'Taskset command',
    'Command used to pin the measurement processes to the reserved cores.'
  ),
  text(
    'tune.measureReserveCores',
    '',
    'admission',
    'Cores shared out',
    'Cores to split between the measurement and the rest, like 0-7. Empty uses every core.'
  ),
  num(
    'tune.measureReserveMinCpus',
    4,
    'admission',
    'Fewest cores to reserve',
    'With fewer cores than this the measurement does not reserve and the queue holds instead.',
    { min: 2, step: 1 }
  ),
  num(
    'tune.measureReserveProbeS',
    300,
    'admission',
    'Reserve check validity',
    'How long a successful check that cores can be changed is trusted.',
    { min: 10, step: 10, unit: 's' }
  ),
  bool(
    'tune.measureReserveBoxes',
    true,
    'admission',
    'Confine other containers',
    'On: containers outside the measurement also move to the remaining cores while it runs.'
  ),
  num(
    'tune.measureHoldMaxS',
    3600,
    'admission',
    'Longest exclusive hold',
    'Without reserved cores, a measurement by text stops holding the queue after this long.',
    { min: 60, step: 60, unit: 's' }
  ),
  num(
    'tune.measureIntruderPct',
    20,
    'admission',
    'Intruder CPU threshold',
    'A process outside the measurement that burns this share of a core on the reserved cores is listed as an intruder.',
    { min: 1, max: 100, step: 5, unit: '%' }
  ),
  bool(
    'tune.measureConfineIntruders',
    false,
    'admission',
    'Confine intruders too',
    'On: the systemd unit of an intruder also moves to the remaining cores while the measurement runs.'
  )
]
