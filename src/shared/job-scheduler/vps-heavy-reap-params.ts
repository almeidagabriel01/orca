import { type ParamDef, bool, list, num, text } from './vps-heavy-param-types'

/** Faxina (`vps-heavy reap`): o que mata só com regra certa e o que só avisa. */
export const REAP_PARAMS: ParamDef[] = [
  bool(
    'tune.reapEnabled',
    true,
    'reap',
    'Clean up stuck locks and processes',
    'Off: the queue never runs the cleanup by itself. `vps-heavy reap` still works by hand.'
  ),
  bool(
    'tune.reapWarnOnly',
    false,
    'reap',
    'Only warn',
    'On: the cleanup writes what it found to reap.log and the queue list, and stops nothing.'
  ),
  num('tune.reapEveryS', 600, 'reap', 'Cleanup interval', 'Time between two cleanup runs.', {
    min: 60,
    step: 60,
    unit: 's'
  }),
  list(
    'tune.reapLocks',
    ['~/.mac-sim-lock', '~/.mac-emu-lock'],
    'reap',
    'Watched lock files',
    'One path per line. A holder that only runs a shell or sleep, without a live parent, is stopped.'
  ),
  num(
    'tune.reapLockS',
    21600,
    'reap',
    'Stuck lock age',
    'A lock holder younger than this is never stopped.',
    { min: 600, step: 600, unit: 's' }
  ),
  num(
    'tune.reapOrphanS',
    10800,
    'reap',
    'Orphan test or build age',
    'A test or build whose parent died is stopped only after this age and no CPU use.',
    { min: 600, step: 600, unit: 's' }
  ),
  num(
    'tune.reapIdleS',
    1800,
    'reap',
    'Time without CPU',
    'A process counts as stopped after this long without CPU or disk writes.',
    { min: 60, step: 60, unit: 's' }
  ),
  num(
    'tune.reapCpuPct',
    1,
    'reap',
    'CPU that still counts as idle',
    'Average CPU below this share of one core counts as no CPU.',
    { min: 0, max: 100, step: 0.5, unit: '%' }
  ),
  num(
    'tune.reapWaitS',
    1800,
    'reap',
    'Wait of a job without its agent',
    'A waiting job whose agent died is canceled after this wait.',
    { min: 60, step: 60, unit: 's' }
  ),
  num(
    'tune.reapTailS',
    1800,
    'reap',
    'Tail of a deleted file',
    'A tail -f whose file stays missing this long is stopped.',
    { min: 60, step: 60, unit: 's' }
  ),
  bool(
    'tune.reapContainers',
    true,
    'reap',
    'Stop orphan test containers',
    'Stops (docker stop, never rm) a testcontainers container with no live ryuk, no connection on its published ports in two passes in a row, older than the age below, and not created by a running queue job.'
  ),
  num(
    'tune.reapContainerH',
    6,
    'reap',
    'Orphan test container age',
    'A test container younger than this is never stopped.',
    { min: 1, step: 1, unit: 'h' }
  ),
  num(
    'tune.reapHealthMinS',
    1,
    'reap',
    'Fast healthcheck warning',
    'A container whose healthcheck runs more often than this is only named in a warning. 0 turns this off.',
    { min: 0, step: 1, unit: 's' }
  ),
  bool(
    'tune.reapSpinKill',
    true,
    'reap',
    'Stop orphan shells stuck on the CPU',
    'On: an orphan shell with no work under it, stuck on the CPU, is stopped when the temp folder its command names is gone. Off: it only warns.'
  ),
  num(
    'tune.reapSpinAgeS',
    3600,
    'reap',
    'Age of an orphan stuck on the CPU',
    'An orphan process younger than this is never counted as stuck on the CPU.',
    { min: 300, step: 300, unit: 's' }
  ),
  num(
    'tune.reapSpinS',
    600,
    'reap',
    'Time stuck on the CPU',
    'The average CPU must stay high this long. The cleanup needs two runs to see it.',
    { min: 60, step: 60, unit: 's' }
  ),
  num(
    'tune.reapSpinCpuPct',
    50,
    'reap',
    'CPU that counts as stuck',
    'An orphan process whose average CPU stays above this share of one core is stuck on the CPU.',
    { min: 5, max: 100, step: 5, unit: '%' }
  ),
  list(
    'tune.reapTempRoots',
    [
      '/tmp',
      '/private/tmp',
      '/var/tmp',
      '/private/var/tmp',
      '/var/folders/*/*/T',
      '/private/var/folders/*/*/T'
    ],
    'reap',
    'Temp folders',
    'One path per line, * matches one name. The folder right under one of these is the temp folder of a test.'
  ),
  text(
    'tune.reapProtectRx',
    String.raw`\b(?:orca[\w.-]*|claude|codex|agy|sshd|dockerd|containerd[\w-]*|com\.docker\.\w+|OrbStack\w*|orbstack[\w-]*|Runner\.\w+|vps-heavy|heavy|GradleDaemon|KotlinCompileDaemon)\b`,
    'reap',
    'Never stop',
    'Pattern for program names that the cleanup never touches.',
    { regex: true }
  ),
  num(
    'tune.reapLogMaxMB',
    1,
    'reap',
    'Cleanup log size',
    'Above this reap.log keeps only the last lines.',
    {
      min: 1,
      step: 1,
      unit: 'MB'
    }
  ),
  num(
    'tune.reapLogKeep',
    2000,
    'reap',
    'Cleanup log lines kept',
    'Lines kept when the file is cut.',
    {
      min: 100,
      step: 500
    }
  ),
  num(
    'tune.stopGraceS',
    15,
    'reap',
    'Stopped command: time to exit cleanly',
    'After a signal or a stop, every process of the command gets this long to exit. Then it is killed, and only then the slot is released.',
    { min: 0, max: 15, step: 5, unit: 's' }
  )
]
