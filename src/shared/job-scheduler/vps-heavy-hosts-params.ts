import { type ParamDef, num, bool, text, list, nums } from './vps-heavy-param-types'

export const HOSTS_PARAMS: ParamDef[] = [
  // ---- teto automático (`vps-heavy slots auto`): aprendido do histórico ----
  num(
    'tune.slotPriorMB',
    2500,
    'admission',
    'Automatic slots: memory guess per heavy command',
    'Starting guess of the peak memory of a heavy command; past runs replace it.',
    { min: 100, step: 100, unit: 'MB' }
  ),
  num(
    'tune.slotPriorCpu',
    1,
    'admission',
    'Automatic slots: cores guess per heavy command',
    'Starting guess of the cores a heavy command uses; past runs replace it.',
    { min: 0.1, step: 0.1 }
  ),
  num(
    'tune.slotPriorN',
    20,
    'admission',
    'Automatic slots: weight of the guess',
    'The guess counts as this many past runs.',
    { min: 0, step: 5 }
  ),
  num(
    'tune.slotRecalcS',
    3600,
    'admission',
    'Automatic slots: recalculate every',
    'A new value is used when two calculations in a row differ. New hardware applies at once.',
    { min: 60, step: 600, unit: 's' }
  ),
  num(
    'tune.slotRaiseS',
    60,
    'admission',
    'Automatic slots: seconds between raises',
    'With spare memory and CPU and commands waiting only for a slot, one more is allowed.',
    { min: 1, step: 10, unit: 's' }
  ),
  // ---- máximo automático (lido pelo Orca) ----
  bool(
    'autoMax',
    true,
    'autoMax',
    'Automatic maximum for vps-heavy',
    'Orca raises and lowers the commands that run at once.'
  ),
  num('minJobs', 2, 'autoMax', 'Minimum (auto)', 'The automatic maximum never goes below this.', {
    hw: true,
    min: 1,
    step: 1,
    defFn: (host) => Math.max(2, Math.round(host.cpus * 0.6))
  }),
  num(
    'maxJobs',
    999,
    'autoMax',
    'Maximum (auto)',
    'The automatic maximum never goes above this or the vps-heavy slots.',
    { min: 1, max: 999, step: 1 }
  ),
  num(
    'cpuLow',
    0.9,
    'autoMax',
    'CPU load that still allows raising (0 to 1)',
    'Above this the maximum stops growing.',
    { min: 0, max: 1, step: 0.01 }
  ),
  num(
    'cpuHigh',
    0.98,
    'autoMax',
    'CPU load that lowers the maximum (0 to 1)',
    'Above this threshold, Orca reduces the maximum when it also detects resource pressure.',
    { min: 0.1, max: 1, step: 0.01 }
  ),
  num('raiseS', 60, 'autoMax', 'Seconds between increases', 'Least time between two raises.', {
    min: 0,
    step: 5,
    unit: 's'
  }),
  num('lowerS', 30, 'autoMax', 'Seconds between decreases', 'Least time between two drops.', {
    min: 0,
    step: 5,
    unit: 's'
  }),
  num(
    'reserveMB',
    null,
    'autoMax',
    'Memory reserve (auto)',
    'Empty = the Memory reserve of the Capacity group.',
    { hw: true, min: 0, step: 256, unit: 'MB', nullable: true }
  ),
  num(
    'projectBoost',
    1000,
    'autoMax',
    'Priority project boost',
    'Priority points a priority project adds to its commands.',
    { min: 0, step: 100 }
  ),
  // ---- Mac em uso ----
  num(
    'tune.macBusyJobs',
    1,
    'mac',
    'Mac in use: commands allowed',
    'While the owner uses the Mac, at most this many heavy commands run.',
    { min: 0, step: 1 }
  ),
  num(
    'tune.macBusyCpuShare',
    0.25,
    'mac',
    'Mac in use: CPU share',
    'Share of the cores the queue may use while the Mac is in use.',
    { min: 0, max: 1, step: 0.05 }
  ),
  num(
    'tune.macIdleS',
    300,
    'mac',
    'Mac counts as idle after',
    'Seconds without keyboard or mouse.',
    { min: 0, step: 60, unit: 's' }
  ),
  // ---- Mac (native_conf) ----
  bool('offload', true, 'mac', 'Send to the Mac', 'The script may run commands on the Mac peer.'),
  text('macPeer', 'mac', 'mac', 'Mac peer', 'ssh alias of the Mac.'),
  list(
    'macRoots',
    ['~/orca/workspaces', '~/DEV'],
    'mac',
    'Folders searched for clones',
    'One folder per line.'
  ),
  num('macScanDepth', 5, 'mac', 'Clone search depth', 'Folder levels searched under each root.', {
    min: 1,
    step: 1
  }),
  num(
    'macCheckTimeoutS',
    20,
    'mac',
    'Mac check timeout',
    'How long to wait for the Mac to answer a check.',
    { min: 1, step: 5, unit: 's' }
  ),
  nums(
    'macRetryCodes',
    [126, 127, 255],
    'mac',
    'Exit codes that retry on the VPS',
    'A command that exits with one of these on the Mac runs again on the VPS.',
    { min: 0, max: 255 }
  ),
  text(
    'macAllow',
    'vitest|jest|pytest|\\btsc\\b|typecheck|\\blint\\b|oxlint|eslint|\\btest\\b|check',
    'mac',
    'Commands the Mac may run (regex)',
    'Only commands that match can go to the Mac.',
    { regex: true }
  ),
  text(
    'macDeny',
    'deploy|release|publish|git push|supabase|docker|psql|localhost|127\\.0\\.0\\.1|playwright|maestro|\\be2e\\b|xcodebuild|gradle|emulator|simctl|lighthouse|perf/|(?<![\\w-])build(?![\\w-])|--fix|--write|--update|\\s-u(\\s|$)|(npm|pnpm|yarn|bun) (ci|install|add)\\b|systemctl|\\bgh ',
    'mac',
    'Commands never sent to the Mac (regex)',
    'Commands that match always stay on the VPS.',
    { regex: true }
  ),
  list(
    'macMoveRepos',
    [],
    'mac',
    'Repos the owner may move to the Mac',
    'One regex of the origin URL per line. A manual move-host of these repos skips the allow/deny lists.'
  ),
  list(
    'macMoveGroups',
    ['e2e'],
    'mac',
    'Groups sent to a free Mac',
    'A job of a macMoveRepos repo that waits only for the slot of one of these groups goes to the Mac on its own when the Mac is free. Empty = off.'
  ),
  num(
    'macMinS',
    60,
    'mac',
    'Shortest command worth sending',
    'A command expected to be shorter than this stays on the VPS.',
    { min: 0, step: 10, unit: 's' }
  ),
  num(
    'macColdS',
    240,
    'mac',
    'Cold start penalty',
    'Extra time counted for a command whose clone is not prepared.',
    { min: 0, step: 30, unit: 's' }
  ),
  num(
    'macExistsTtlS',
    600,
    'mac',
    'Clone check stays valid for',
    'How long the answer "this project exists on the Mac" is kept.',
    { min: 0, step: 60, unit: 's' }
  ),
  num(
    'macPrepTimeoutS',
    900,
    'mac',
    'Prepare timeout',
    'How long preparing the clone on the Mac may take.',
    { min: 10, step: 60, unit: 's' }
  ),
  bool(
    'macVerifyFailure',
    true,
    'mac',
    'Re-run a failure on the VPS',
    'A command that fails on the Mac is run again on the VPS to confirm.'
  ),
  num(
    'macBadDays',
    14,
    'mac',
    'Days a bad project stays on the VPS',
    'After an environment failure the project is not sent for this long.',
    { min: 0, step: 1, unit: 'days' }
  ),
  list(
    'macLocks',
    ['~/.mac-sim-lock', '~/.mac-emu-lock'],
    'mac',
    'Lock files that block the Mac',
    'One path per line. While a lock is held, nothing is sent.'
  ),
  text(
    'macMirrorRoot',
    '~/.cache/vps-heavy-mirrors',
    'mac',
    'Mirror folder',
    'Where mirrors of projects without a clone are kept.'
  ),
  num('macMirrorDays', 7, 'mac', 'Days a mirror is kept', 'Older mirrors are removed.', {
    min: 0,
    step: 1,
    unit: 'days'
  }),
  num(
    'macMirrorKeep',
    0,
    'mac',
    'Mirrors per repo',
    'At most this many mirrors per repo. 0 = from the Mac: its queue slots, within the free disk share below.',
    { min: 0, step: 1 }
  ),
  num(
    'macMirrorDiskShare',
    0.5,
    'mac',
    'Disk share for mirrors',
    'With the automatic number, mirrors may use up to this share of the Mac free disk.',
    { min: 0.05, max: 1, step: 0.05 }
  ),
  bool(
    'macNoClone',
    true,
    'mac',
    'Repos without a Mac clone',
    'A repo with no clone on the Mac still goes: the mirror comes from origin and a bundle from here.'
  ),
  num(
    'macMaxMB',
    200,
    'mac',
    'Largest copy sent',
    'A project bigger than this is not copied to the Mac.',
    { min: 1, step: 50, unit: 'MB' }
  ),
  num(
    'macDockerWaitS',
    90,
    'mac',
    'Wait for Docker on the Mac',
    'How long to wait for Docker to be ready.',
    { min: 0, step: 10, unit: 's' }
  )
]
