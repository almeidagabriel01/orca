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
  num(
    'tune.macOriginBelowKBps',
    512,
    'mac',
    'Prefer direct remote fetch below',
    'When measured VPS-to-Mac throughput is below this rate, the Mac fetches commits directly from origin or fork remotes instead of pulling them from the VPS. 0 disables.',
    { min: 0, step: 128, unit: 'KB/s' }
  ),
  text(
    'tune.macPackCompress',
    'auto',
    'mac',
    'Mirror transfer compression',
    'Wire compression for mirror uploads and returned files: auto (zstd when both hosts have it, otherwise gzip), zstd, gzip, or none.'
  ),
  bool(
    'tune.macCloneDeps',
    true,
    'mac',
    'Clone dependencies on APFS',
    'Seed node_modules in a new mirror slot via copy-on-write (cp -cR) from a verified sibling mirror with the same lockfile stamp.'
  ),
  // ---- Mac (native_conf) ----
  bool(
    'offload',
    true,
    'mac',
    'Send to the Mac',
    'Used only on a host without Orca. With Orca, the Run on Mac switch decides.'
  ),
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
    'macDeny',
    'deploy|release|publish|produ[cç][aã]o|--prod(?![\\w-])',
    'mac',
    'Words that count as publishing (regex)',
    'A command, or a script outside git, that matches stays on the VPS. Everything else may go to the Mac, except secrets, services that only run here, commands whose result belongs here and files that are too large.',
    { regex: true }
  ),
  list(
    'macMoveRepos',
    [],
    'mac',
    'Repos the owner may move to the Mac',
    'One regex of the origin URL per line. E2E jobs only go to the Mac from these repos, and a manual move-host of them also moves commands that publish.'
  ),
  list(
    'macMoveGroups',
    ['e2e'],
    'mac',
    'Groups sent to a free Mac',
    'A job of a macMoveRepos repo that waits only for the slot of one of these groups goes to the Mac on its own when the Mac is free. Empty = off.'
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
    'tune.macSplitKBps',
    512,
    'mac',
    'Split slow mirror uploads below',
    'Use up to eight SSH connections for packs of 2 MiB or more if the last upload was slower. 0 = never, -1 = always.',
    { min: -1, step: 1, unit: 'KB/s' }
  ),
  num(
    'tune.macSplitTtlS',
    600,
    'mac',
    'Mirror upload speed stays valid for',
    'After this time without a measurement, automatic mode tries one connection again.',
    { min: 0, step: 60, unit: 's' }
  ),
  num(
    'tune.macMirrorIdleKeep',
    1,
    'mac',
    'Idle mirrors kept per repo',
    'Maximum idle mirror slots kept per repository after jobs finish (pruned by least recently used). Active slots are never removed. 0 = unlimited.',
    { min: 0, step: 1 }
  ),
  num(
    'tune.macMirrorMaxGB',
    0,
    'mac',
    'Total mirror limit (tune)',
    'Total disk limit for all Mac mirrors combined (reclaimable bytes only). 0 = automatic from Mac disk, -1 = disabled.',
    { min: -1, step: 1, unit: 'GB' }
  ),
  num(
    'tune.macMirrorTotalShare',
    0.03,
    'mac',
    'Total disk share for mirrors',
    'Automatic total mirror ceiling as a fraction of the Mac total disk (combined with macMirrorDiskShare of free space). 0 = free-space share only.',
    { min: 0, max: 1, step: 0.01 }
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
    false,
    'mac',
    'Re-run every failure on the VPS',
    'Off: a test that fails on the Mac is the result, and only a failure that looks like the Mac environment (busy port, missing file or program) runs again here. On: every failure runs again here.'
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
