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
    'tune.strictAlone',
    false,
    'admission',
    'Measurement runs alone',
    'On: a measurement holds the whole queue and the fast lane (old mode). Off: it reserves only its own cores (CPU from history), one measurement at a time.'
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
    { hw: true, min: 0, step: 512, unit: 'MB' }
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
    'tune.measureBadS',
    90,
    'admission',
    'Invalid measurement after',
    'A running measurement is stopped as invalid after this long under CPU or disk pressure caused with other work on the machine.',
    { min: 6, step: 10, unit: 's' }
  ),
  num(
    'tune.measureCalmHoldS',
    1800,
    'admission',
    'Hold for a calm machine',
    'A measurement waiting for a calm machine holds new heavy jobs for up to this long. After that the queue moves on.',
    { min: 0, step: 60, unit: 's' }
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
    'tune.exclusiveFromH',
    0,
    'admission',
    'Exclusive window start',
    'Hour (local time) from which --exclusive jobs may start. Outside the window they wait without holding the queue; run-now skips it. Same start and end turns the window off.',
    { min: 0, max: 23, step: 1, unit: 'h' }
  ),
  num(
    'tune.exclusiveToH',
    0,
    'admission',
    'Exclusive window end',
    'Hour (local time) at which the window closes. A running exclusive job is not stopped.',
    { min: 0, max: 23, step: 1, unit: 'h' }
  ),
  num(
    'tune.exclusiveMaxWaitS',
    3600,
    'admission',
    'Exclusive window wait limit',
    'An --exclusive job asked for more than this long before the window opens is not queued: it exits with code 78 without running. --no-window skips the window.',
    { min: 0, step: 300, unit: 's' }
  ),
  num(
    'tune.strictMaxWaitS',
    3600,
    'admission',
    'Measurement wait warning',
    'When a measurement is predicted to wait longer than this, the queue listing names the job that causes it.',
    { min: 0, step: 60, unit: 's' }
  ),
  num(
    'tune.strictChainMax',
    2,
    'admission',
    'Measurements in a row',
    'How many waiting measurements run back to back before other commands get a turn. 0 removes the limit.',
    { min: 0, step: 1 }
  ),
  num(
    'tune.strictChainPauseS',
    600,
    'admission',
    'Turn after measurements',
    'After the limit of measurements in a row, the queue runs other commands for this long before reserving again.',
    { min: 0, step: 60, unit: 's' }
  ),
  num(
    'tune.strictOverrunFrac',
    0.2,
    'admission',
    'Overdue job estimate',
    'A running job past its usual duration is expected to need this fraction more of the time it has already run.',
    { min: 0.05, step: 0.05 }
  )
]
