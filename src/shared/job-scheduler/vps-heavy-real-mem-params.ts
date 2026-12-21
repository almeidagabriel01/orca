import type { ParamDef } from './vps-heavy-param-types'
import { bool, num, text } from './vps-heavy-param-types'

/** Memória real no Mac, histórico confiável, emulador esquecido, quase-duplicados e teto por sessão (14/12/2026). */
export const REAL_MEM_PARAMS: ParamDef[] = [
  bool(
    'tune.macRealMem',
    true,
    'mac',
    'Mac: real memory',
    'Measures each process by its physical footprint (the Activity Monitor number). Off: RSS, which misses compressed memory and swap.'
  ),
  bool(
    'tune.macFreeActivity',
    false,
    'mac',
    'Mac: free memory as Activity Monitor',
    'Off: free memory is what memory_pressure reports (inactive, compressible and purgeable memory count as free, as the kernel sees it). On: the lower of that and total minus apps, wired and compressed.'
  ),
  num(
    'tune.simIdleH',
    6,
    'mac',
    'Turn off an unused emulator after',
    'An emulator or simulator outside the queue with no test, client or lock for this long is shut down and logged. 0 never turns it off.',
    { min: 0, step: 1, unit: 'h' }
  ),
  text(
    'tune.simUseRx',
    'maestro|xcodebuild|simctl|xctest|detox|appium|flutter|fastlane|gradle.*(?:connected|install)|(?:^|/)adb\\s(?!.*fork-server)',
    'mac',
    'Processes that use an emulator (regex)',
    'While a process matches, no emulator or simulator is turned off.',
    { regex: true }
  ),
  text(
    'tune.costArgRx',
    'samples|pct|percent|res(?:olution)?|width|height|scale|quality|fps|frames|threads|workers|shard',
    'estimate',
    'Options that change the cost (regex)',
    'A command with another value for one of these options, or with other options, does not borrow the duration of a related command.',
    { regex: true }
  ),
  text(
    'tune.staleFileRx',
    '\\.(?:py|sh|rb|json|ya?ml|blend)$',
    'estimate',
    'Files that invalidate history (regex)',
    'If a file named in the command changed after a past run, that run no longer counts as reliable history (short lane and brake floor).',
    { regex: true }
  ),
  num(
    'tune.shortOverrun',
    3,
    'shortLane',
    'Short command that overruns',
    'A short command running longer than this many times its estimate (and the short limit) counts as heavy again: it takes a slot, blocks the brake floor and can be paused.',
    { min: 1, step: 0.5, unit: 'x' }
  ),
  text(
    'tune.dedupeIgnoreRx',
    'workers|max-workers|maxWorkers|reporter|(?:test-|hook-|global-)?timeout|testTimeout|hookTimeout|silent|quiet|verbose|color|no-color',
    'admission',
    'Options ignored when merging duplicates (regex)',
    'Two runs of the same command in the same folder that differ only in these options count as one: the second reuses the first result.',
    { regex: true }
  ),
  num(
    'tune.sessionMaxWaiting',
    4,
    'admission',
    'Waiting jobs per agent session',
    'Above this a session’s next job waits outside the queue, so jobs from other sessions get ahead. 0 has no limit.',
    { min: 0, step: 1 }
  ),
  num(
    'tune.reuseS',
    900,
    'admission',
    'Reuse a passing result for',
    'The same test or check that passed this recently on the same code returns the saved output without running again. 0 always runs.',
    { min: 0, step: 60, unit: 's' }
  ),
  text(
    'tune.reuseRx',
    'vitest|jest|pytest|playwright|\\btsc\\b|typecheck|\\blint\\b|oxlint|eslint|\\btest\\b|check',
    'admission',
    'Commands whose result can be reused (regex)',
    'Only these reuse a recent passing result; deploy, build and install always run.',
    { regex: true }
  ),
  num(
    'tune.histPsiMax',
    60,
    'estimate',
    'History: crowded run, CPU pressure',
    'A run whose average CPU pressure reached this is left out of the typical CPU (it got less CPU than it needed).',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  num(
    'tune.histLoadPerCore',
    2,
    'estimate',
    'History: crowded run, load per core',
    'A run whose average load per core reached this is left out of the typical CPU.',
    { min: 0, step: 0.5 }
  ),
  num(
    'tune.histCutoffTs',
    0,
    'estimate',
    'History: cutoff date',
    'Runs without measured load recorded before this epoch (seconds) count as crowded. 0 turns it off.',
    { min: 0, step: 1 }
  )
]
