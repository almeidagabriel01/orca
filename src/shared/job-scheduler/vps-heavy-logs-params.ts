import { type ParamDef, bool, num, text } from './vps-heavy-param-types'

export const LOGS_PARAMS: ParamDef[] = [
  // ---- elo com o Orca ----
  bool(
    'nativeQueue',
    true,
    'orca',
    'Use the Orca queue on this host',
    'Off: the script queues by itself here. The other settings still apply.'
  ),
  text('orca', 'orca', 'orca', 'Orca command', 'Program used to talk to Orca.'),
  num(
    'priority',
    100,
    'orca',
    'Queue priority',
    'Priority sent to Orca when a command asks for priority.',
    { min: -1000, max: 1000, step: 10 }
  ),
  num('pollMs', 1000, 'orca', 'Poll interval', 'How often a waiting command asks Orca.', {
    min: 100,
    step: 100,
    unit: 'ms'
  }),
  num(
    'connectTimeoutS',
    30,
    'orca',
    'Connect timeout',
    'How long to wait for Orca before using the script queue alone.',
    { min: 1, step: 5, unit: 's' }
  ),
  num(
    'releaseTimeoutS',
    5,
    'orca',
    'Release timeout',
    'How long to wait when handing the slot back.',
    { min: 1, step: 1, unit: 's' }
  ),
  num('moveTimeoutS', 60, 'orca', 'Move timeout', 'How long a move to another host may take.', {
    min: 1,
    step: 5,
    unit: 's'
  }),
  text('userDataPath', '', 'orca', 'Orca data folder', 'Empty = the default Orca data folder.'),
  // ---- registros ----
  num(
    'tune.histMaxMB',
    2,
    'logs',
    'History file size',
    'Above this history.jsonl keeps only the last lines.',
    { min: 1, step: 1, unit: 'MB' }
  ),
  num(
    'automaxLogMB',
    1,
    'logs',
    'Automatic maximum log size',
    'Above this size, Orca trims automax.jsonl.',
    { min: 1, unit: 'MB' }
  ),
  num(
    'automaxLogLines',
    2000,
    'logs',
    'Automatic maximum log lines kept',
    'Recent lines kept when Orca trims the file.',
    { min: 1, step: 100 }
  ),
  num('tune.histKeep', 5000, 'logs', 'History lines kept', 'Lines kept when the file is cut.', {
    min: 100,
    step: 500
  }),
  num(
    'tune.decisionsMaxMB',
    4,
    'logs',
    'Decisions file size',
    'Above this decisions.jsonl keeps only the last lines.',
    { min: 1, step: 1, unit: 'MB' }
  ),
  num(
    'tune.decisionsKeep',
    20000,
    'logs',
    'Decision lines kept',
    'Lines kept when the file is cut.',
    { min: 100, step: 1000 }
  ),
  num(
    'tune.brakeLogMaxMB',
    1,
    'logs',
    'Brake log size',
    'Above this brake.log keeps only the last lines.',
    { min: 1, step: 1, unit: 'MB' }
  ),
  num(
    'tune.brakeLogKeep',
    2000,
    'logs',
    'Brake log lines kept',
    'Lines kept when the file is cut.',
    { min: 100, step: 500 }
  ),
  // ---- previsão ----
  num(
    'tune.paceAfterS',
    300,
    'estimate',
    'Use own pace after',
    'A job that prints "done/total" is forecast by its own pace after running this long.',
    { min: 0, step: 60, unit: 's' }
  ),
  text(
    'tune.paceRx',
    String.raw`(?<![\w./:-])(\d{1,6})\s?/\s?(\d{1,6})(?![\w/:-]|\.\d)`,
    'estimate',
    'Progress pattern',
    'Pattern for "done/total" in the job output. The first group is done, the second is total.',
    { regex: true }
  ),
  num(
    'tune.etaTailPct',
    0.1,
    'estimate',
    'Forecast range cut',
    'Share of past forecast errors left out at each end of the range.',
    { min: 0, max: 0.45, step: 0.05 }
  ),
  bool(
    'tune.cpuDelivered',
    true,
    'admission',
    'Use the cores the machine delivers',
    'Linux: admission, job limit and CPU quota use the cores that really arrive, measured from CPU ticks while the machine is full. Off: the contracted cores.'
  )
]
