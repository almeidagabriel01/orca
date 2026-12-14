import { type ParamDef, num, bool, text, classes, nums } from './vps-heavy-param-types'

export const ADMISSION_PARAMS: ParamDef[] = [
  num(
    'tune.tailFactor',
    2,
    'estimate',
    'Long duration threshold',
    'For commands that match the long-tail pattern, use the upper percentile if it exceeds the median by this factor.',
    { min: 1, step: 0.1, unit: 'x' }
  ),
  num(
    'tune.rampFactor',
    1.5,
    'admission',
    'Startup memory factor',
    'For a new command without history, multiply its current memory use by this factor.',
    { min: 1, step: 0.1, unit: 'x' }
  ),
  text(
    'tune.autoGroupRx',
    'orca-ref',
    'admission',
    'Automatic group pattern',
    'Match the working folder or command to group check:changed runs.',
    { regex: true }
  ),
  text(
    'tune.autoGroupName',
    'orca-check',
    'admission',
    'Automatic group name',
    'Use letters, numbers, dots, underscores or hyphens. Leave empty to disable grouping.'
  ),

  num(
    'tune.histN',
    10,
    'estimate',
    'Runs used for the estimate',
    'Most recent runs of a command that feed the estimate.',
    { min: 1, step: 1 }
  ),
  num(
    'tune.memPct',
    0.5,
    'estimate',
    'Memory percentile',
    'Share of past peaks the estimate must cover (0 to 1).',
    { min: 0.1, max: 1, step: 0.05 }
  ),
  num(
    'tune.memFactor',
    1,
    'estimate',
    'Memory safety factor',
    'The memory estimate is multiplied by this.',
    { min: 0.5, step: 0.05, unit: 'x' }
  ),
  num(
    'tune.tailPct',
    0.9,
    'estimate',
    'Duration percentile for long tails',
    'Only commands that match the long-tail pattern use this percentile (0 to 1).',
    { min: 0.1, max: 1, step: 0.05 }
  ),
  num(
    'tune.failMemFactor',
    1.5,
    'estimate',
    'Memory factor after a resource failure',
    'A command that failed for memory is estimated this many times larger.',
    { min: 1, step: 0.1, unit: 'x' }
  ),
  num(
    'tune.unknownMB',
    800,
    'estimate',
    'Memory of a command with no history',
    'Assumed until the first run shows the real peak.',
    { min: 0, step: 100, unit: 'MB' }
  ),
  classes(
    'tune.classes',
    [
      ['check:changed', 6000, 900],
      ['build|gradle|xcodebuild|assemble', 4000, 600],
      ['vitest|jest|test|pytest', 2500, 300],
      ['tsc', 1500, 120],
      ['lint|eslint|oxlint', 1000, 60],
      ['npm ci|pnpm install|npm install', 1500, 180],
      ['playwright|e2e|maestro|lighthouse', 3000, 600],
      ['remotion', 3000, 600]
    ],
    'estimate',
    'Default by command type',
    'One line each: regex, memory in MB, duration in s. The first match wins.'
  ),
  text(
    'tune.classRx',
    'gradle|xcodebuild|playwright|vitest|jest|tsc|eslint|oxlint|bun|maestro|lighthouse|remotion|chrom|qemu|emulator|docker|java',
    'estimate',
    'Heavy command types (regex)',
    'Used to name the kind of load in the list.',
    { regex: true }
  ),
  text(
    'tune.testRx',
    'vitest|jest|playwright|pytest|mocha|e2e|maestro|\\btest\\b',
    'estimate',
    'Test commands (regex)',
    'Commands that match count as tests.',
    { regex: true }
  ),
  text(
    'tune.tailRx',
    'playwright|e2e|maestro|lighthouse',
    'estimate',
    'Long-tail commands (regex)',
    'Commands that match use the duration percentile for long tails.',
    { regex: true }
  ),
  text(
    'tune.keywordsRx',
    'check:changed|xcodebuild|gradle|assemble|build|vitest|jest|pytest|test|tsc|oxlint|eslint|lint|npm ci|pnpm install|npm install|playwright|e2e|maestro|lighthouse|remotion',
    'estimate',
    'Words that name a command family (regex)',
    'Commands with the same matching words share history.',
    { regex: true }
  ),
  text(
    'tune.familyFileRx',
    '\\S+\\.(?:[cm]?[jt]sx?|py|rb|go|java|kt|spec|test)',
    'estimate',
    'File names left out of the family (regex)',
    'Matching file arguments are ignored, so runs on different files share history.',
    { regex: true }
  ),
  nums(
    'tune.cutRc',
    [143, -15, 130, -2, 137, -9],
    'estimate',
    'Exit codes of a cut run',
    'A run that ends with one of these codes was cut short and does not count as a duration.',
    { min: -255, max: 255 }
  ),
  num(
    'tune.durationFactor',
    1.15,
    'estimate',
    'Duration factor',
    'The duration estimate is the median multiplied by this.',
    { min: 0.5, step: 0.05, unit: 'x' }
  ),
  num(
    'tune.filesExp',
    0.5,
    'estimate',
    'File count exponent',
    'With 2 or more files on the command line, the duration scales by (files now / files before) to this power.',
    { min: 0, max: 2, step: 0.1 }
  ),
  // ---- admissão e espera ----
  num(
    'tune.headS',
    300,
    'admission',
    'Seconds before the head reserves memory',
    'The first waiting command reserves its memory after this long.',
    { min: 0, step: 30, unit: 's' }
  ),
  num(
    'tune.ageS',
    1200,
    'admission',
    'Seconds before order by cost stops',
    'A command waiting this long is not passed by a shorter one.',
    { min: 0, step: 60, unit: 's' }
  ),
  num(
    'tune.rampS',
    180,
    'admission',
    'Memory ramp-up',
    'A new command reserves its memory this long.',
    { min: 0, step: 30, unit: 's' }
  ),
  num(
    'tune.unknownGapS',
    20,
    'admission',
    'Gap between commands with no history',
    'The next one waits to see the memory of the one that just started.',
    { min: 0, step: 5, unit: 's' }
  ),
  num(
    'tune.smallS',
    300,
    'admission',
    'Small command passes an exclusive one',
    'A command shorter than this and that fits may pass.',
    { min: 0, step: 30, unit: 's' }
  ),
  num(
    'tune.idleS',
    900,
    'admission',
    'Idle after',
    'A running command with no CPU for this long stops holding a heavy slot.',
    { min: 0, step: 60, unit: 's' }
  ),
  num(
    'tune.idleKillS',
    0,
    'admission',
    'Kill an idle command after',
    '0 = never. Otherwise the idle tree is stopped after this long.',
    { min: 0, step: 60, unit: 's' }
  ),
  num(
    'tune.waitS',
    7200,
    'admission',
    'Give up waiting after',
    'No slot in this time: the command exits with code 75.',
    { min: 60, step: 600, unit: 's' }
  ),
  num(
    'tune.warnS',
    540,
    'admission',
    'Warn when the wait plus estimate passes',
    'Agents are told when wait plus duration is longer than this.',
    { min: 0, step: 30, unit: 's' }
  ),
  num(
    'tune.marginMB',
    3000,
    'admission',
    'Memory margin',
    'Memory kept free before a command is admitted.',
    {
      min: 0,
      step: 100,
      unit: 'MB',
      defFn: (host) => (host.platform === 'darwin' ? 2500 : 3000)
    }
  ),
  num(
    'tune.maxCpuPerCore',
    1.5,
    'admission',
    'CPU limit per core',
    'Running load above cores times this holds new commands.',
    {
      min: 0.1,
      step: 0.1,
      defFn: (host) => (host.platform === 'darwin' ? 0.6 : 1.5)
    }
  ),
  num(
    'tune.minRun',
    2,
    'admission',
    'Commands that pass a full CPU',
    'Up to this many commands start even when the CPU is full.',
    {
      min: 0,
      step: 1,
      defFn: (host) => (host.platform === 'darwin' ? 1 : 2)
    }
  ),
  text(
    'tune.strictRx',
    'perf/medir|lighthouse',
    'admission',
    'Measurements (regex)',
    'Commands that match run alone.',
    { regex: true }
  ),
  bool(
    'tune.dedupeTty',
    false,
    'admission',
    'Dedupe commands run from a terminal',
    'On: a terminal command can lead a dedupe group.'
  ),
  num(
    'tune.prioPauseS',
    21600,
    'admission',
    'Project priority pauses others for',
    'Longest time a priority project may pause the others.',
    { min: 0, step: 600, unit: 's' }
  )
]
