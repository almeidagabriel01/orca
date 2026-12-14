import { type ParamDef, num, bool, text, panel } from './vps-heavy-param-types'

export const BRAKE_PARAMS: ParamDef[] = [
  // ---- freio (brake.*) ----
  bool(
    'brake.enabled',
    true,
    'brake',
    'Brake on',
    'Pause the least important command on overload.',
    panel('brakeEnabled')
  ),
  bool(
    'brake.cpuAlone',
    false,
    'brake',
    'CPU alone can brake',
    'Off: CPU or load never brakes by itself, only memory, disk, swap or latency.',
    { own: true }
  ),
  bool('brake.cgroup', true, 'brake', 'Run in a systemd scope', 'Needed to freeze a command.'),
  num(
    'brake.memReserveMB',
    2500,
    'brake',
    'Memory outside the scope limit',
    'The command scope may use total memory minus this.',
    { min: 0, step: 100, unit: 'MB' }
  ),
  num(
    'brake.cpuPsiHigh',
    80,
    'brake',
    'CPU pressure that triggers it',
    'Percent of time tasks wait for a CPU.',
    { min: 5, max: 100, step: 5, unit: '%', ...panel('brakeCpuPsi') }
  ),
  num(
    'brake.cpuPsiLow',
    60,
    'brake',
    'CPU pressure that releases it',
    'Below this the brake lets go.',
    { min: 1, max: 100, step: 5, unit: '%', ...panel('brakeCpuPsiLow') }
  ),
  num(
    'brake.bandReleaseS',
    120,
    'brake',
    'Release time between the two',
    'A CPU-only brake lets go after this long below the trigger.',
    { min: 10, max: 86400, step: 30, unit: 's', ...panel('brakeBandReleaseS') }
  ),
  num(
    'brake.guaranteeJobs',
    4,
    'brake',
    'Commands a CPU-only brake never blocks',
    'This many heavy commands can always run when memory allows.',
    { min: 1, max: 32, step: 1, ...panel('brakeGuaranteeJobs') }
  ),
  bool(
    'brake.cpuSoft',
    true,
    'brake',
    'Trust history over CPU load',
    'A command known to fit is admitted even with high CPU.',
    panel('brakeCpuSoft')
  ),
  num(
    'brake.memPsiHigh',
    10,
    'brake',
    'Memory pressure that triggers it',
    'PSI some, in percent; full counts at half this value.',
    { min: 1, max: 100, step: 1, unit: '%' }
  ),
  num(
    'brake.memPsiLow',
    3,
    'brake',
    'Memory pressure that releases it',
    'Below this level, memory pressure has eased.',
    { min: 0, max: 100, step: 1, unit: '%' }
  ),
  num('brake.ioPsiHigh', 40, 'brake', 'Disk pressure that triggers it', 'PSI full, in percent.', {
    min: 1,
    max: 100,
    step: 5,
    unit: '%'
  }),
  num(
    'brake.ioPsiLow',
    15,
    'brake',
    'Disk pressure that releases it',
    'Below this the disk counts as calm.',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  num(
    'brake.ioSomeHigh',
    90,
    'brake',
    'Disk wait that triggers it',
    'PSI some on the disk, in percent.',
    { min: 1, max: 100, step: 5, unit: '%' }
  ),
  num(
    'brake.freeMemMB',
    1200,
    'brake',
    'Free memory that triggers it',
    'Available memory below this turns the brake on.',
    { min: 0, step: 100, unit: 'MB', ...panel('brakeFreeMemMB') }
  ),
  num(
    'brake.freeMemOkMB',
    2000,
    'brake',
    'Free memory that releases it',
    'Available memory must be above this to let go.',
    { min: 0, step: 100, unit: 'MB' }
  ),
  num(
    'brake.loadPerCore',
    3,
    'brake',
    'Load per core that triggers it',
    'Load average divided by cores. Only counts with CPU alone on.',
    { min: 0.5, step: 0.5 }
  ),
  num(
    'brake.loadPerCoreOk',
    2,
    'brake',
    'Load per core that releases it',
    'Below this the load counts as calm.',
    { min: 0.5, step: 0.5 }
  ),
  num(
    'brake.swapIoHigh',
    300,
    'brake',
    'Swap traffic that triggers it',
    'Pages per second moved to or from swap.',
    { min: 1, step: 50, unit: '/s' }
  ),
  num(
    'brake.swapPctMin',
    25,
    'brake',
    'Swap use needed for the swap signal',
    'Swap traffic only counts when swap is at least this full.',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  num(
    'brake.diskMinGB',
    5,
    'brake',
    'Free disk that triggers it',
    'Home disk with less free space than this turns the brake on.',
    { min: 0, step: 1, unit: 'GB' }
  ),
  num(
    'brake.sustainS',
    20,
    'brake',
    'Seconds over the limit before braking',
    'A signal must stay over its trigger this long.',
    { min: 1, step: 5, unit: 's' }
  ),
  num(
    'brake.relieveS',
    40,
    'brake',
    'Seconds calm before releasing',
    'The pressure that triggered the brake must ease for this long.',
    { min: 1, step: 5, unit: 's' }
  ),
  num(
    'brake.stateMaxAgeS',
    60,
    'brake',
    'Brake state stays valid for',
    'Orca ignores a brake state older than this.',
    { min: 5, step: 5, unit: 's' }
  ),
  num(
    'brake.pauseGapS',
    15,
    'brake',
    'Seconds between pauses',
    'Least time before the brake pauses another command.',
    { min: 1, step: 5, unit: 's' }
  ),
  num(
    'brake.pauseReliefS',
    60,
    'brake',
    'Seconds a pause has to help',
    'If a pause does not relieve the load in this time, no other command is paused.',
    { min: 5, step: 5, unit: 's' }
  ),
  num(
    'brake.resumeGapS',
    10,
    'brake',
    'Seconds between resumes',
    'Least time between two resumes.',
    { min: 1, step: 5, unit: 's' }
  ),
  num(
    'brake.maxPauseS',
    300,
    'brake',
    'Longest pause',
    'A paused command resumes after this long.',
    { min: 10, max: 86400, step: 30, unit: 's', ...panel('brakeMaxPauseS') }
  ),
  num(
    'brake.immuneS',
    600,
    'brake',
    'Immune after a pause',
    'A command that just resumed is not paused again for this long.',
    { min: 0, step: 60, unit: 's' }
  ),
  num(
    'brake.maxPausesPerJob',
    3,
    'brake',
    'Pauses per command',
    'A command paused this many times is not paused again.',
    { min: 1, step: 1 }
  ),
  num(
    'brake.minRunning',
    1,
    'brake',
    'Commands always left running',
    'The brake never pauses below this many running commands.',
    { min: 0, step: 1 }
  ),
  bool(
    'brake.pauseTests',
    false,
    'brake',
    'Pause tests on overload',
    'Tests are only paused on a hang unless this is on.'
  ),
  text(
    'brake.neverPause',
    'deploy|release|publish|testflight|fastlane|eas build|migrat|lighthouse|perf/medir',
    'brake',
    'Never pause (regex)',
    'Commands that match are never paused.',
    { regex: true }
  ),
  bool(
    'brake.reclaim',
    true,
    'brake',
    'Push a paused command to swap',
    'Frees memory while the command is frozen.'
  ),
  num(
    'brake.reclaimMB',
    128,
    'brake',
    'Memory limit of a frozen command',
    'The scope memory limit while paused.',
    { min: 0, step: 64, unit: 'MB' }
  ),
  num(
    'tune.victimMemStepMB',
    256,
    'brake',
    'Memory difference that ties',
    'When choosing what to pause, a smaller memory difference is a tie and the newest command wins.',
    { min: 0, step: 64, unit: 'MB' }
  ),
  num(
    'tune.victimWriteStepMB',
    1,
    'brake',
    'Disk write difference that ties',
    'When choosing what to pause, a smaller write rate difference is a tie and the newest command wins.',
    { min: 0, step: 1, unit: 'MB/s' }
  ),
  num(
    'tune.victimCpuStep',
    0.5,
    'brake',
    'CPU difference that ties',
    'When choosing what to pause, a smaller CPU difference, in cores, is a tie and the newest command wins.',
    { min: 0, step: 0.5 }
  ),
  num('brake.nice', 10, 'brake', 'CPU priority (nice)', 'Higher is gentler on other work.', {
    min: 0,
    max: 19,
    step: 1
  }),
  num('brake.ioNice', 7, 'brake', 'Disk priority (ionice)', 'Best-effort level, 0 to 7.', {
    min: 0,
    max: 7,
    step: 1
  })
]
