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
  )
]
