import { type ParamDef, num, bool, text, panel, MB } from './vps-heavy-param-types'

export const LANES_PARAMS: ParamDef[] = [
  // ---- travamento ----
  num(
    'brake.stallLatMs',
    1500,
    'stall',
    'Hang: response time that counts',
    'A trivial command slower than this means the machine is hung.',
    { min: 100, max: 60000, step: 100, unit: 'ms', ...panel('brakeStallLatMs') }
  ),
  num(
    'brake.stallMemFull',
    30,
    'stall',
    'Hang: memory stall that counts',
    'PSI full on memory, in percent.',
    { min: 1, max: 100, step: 5, unit: '%', ...panel('brakeStallMemFull') }
  ),
  num(
    'brake.stallIoFull',
    60,
    'stall',
    'Hang: disk stall that counts',
    'PSI full on the disk, in percent.',
    { min: 1, max: 100, step: 5, unit: '%', ...panel('brakeStallIoFull') }
  ),
  num(
    'brake.stallSustainS',
    6,
    'stall',
    'Hang: seconds before cutting',
    'How long the hang signal must last.',
    { min: 1, max: 3600, step: 2, unit: 's', ...panel('brakeStallSustainS') }
  ),
  num(
    'brake.stallGapS',
    10,
    'stall',
    'Hang: seconds between cuts',
    'Least time between two hang pauses.',
    { min: 1, step: 5, unit: 's' }
  ),
  bool(
    'brake.stallPauseTests',
    true,
    'stall',
    'Pause tests when hung',
    'On a real hang, tests can be paused too.',
    panel('brakeStallPauseTests')
  ),
  num(
    'brake.stallHalfLifeH',
    720,
    'stall',
    'Remember a hang for',
    'Half-life of a mix that hung the machine.',
    { min: 1, max: 87600, step: 24, unit: 'h', ...panel('brakeStallHalfLifeH') }
  ),
  num(
    'brake.stallMaxWaitS',
    3600,
    'stall',
    'Longest wait for a hung mix',
    'A command in such a mix waits at most this long.',
    { min: 10, max: 604800, step: 300, unit: 's', ...panel('brakeStallMaxWaitS') }
  ),
  num(
    'brake.stallSlackMB',
    16000,
    'stall',
    'Spare memory that lets a hung mix run',
    'With this much memory free the mix is allowed again.',
    { hw: true, min: 0, step: 1000, unit: 'MB', ...panel('brakeStallSlackMB') }
  ),
  // ---- faixa curta ----
  bool(
    'brake.shortBypass',
    true,
    'shortLane',
    'Short lane on',
    'Known short commands start without waiting for a slot.'
  ),
  num(
    'brake.shortExtra',
    2,
    'shortLane',
    'Short lane slots',
    'Extra slots for short commands. 0 turns the lane off.',
    {
      hw: true,
      min: 0,
      max: 999,
      step: 1,
      ...panel('shortLaneSlots')
    }
  ),
  num(
    'brake.shortMaxS',
    300,
    'shortLane',
    'Short command: longest duration',
    'A command learned to run longer is not short.',
    { min: 1, step: 30, unit: 's', ...panel('shortLaneMaxMs', 1000) }
  ),
  num(
    'brake.shortMaxMB',
    0,
    'shortLane',
    'Short command: memory cap',
    '0 = no cap: it starts if its memory fits in the free memory.',
    { min: 0, step: 256, unit: 'MB', ...panel('shortLaneMemoryCapBytes', MB) }
  ),
  num(
    'brake.shortMinSamples',
    2,
    'shortLane',
    'Short command: past runs required',
    'Runs needed before a command counts as short.',
    { min: 1, step: 1, ...panel('shortLaneMinSamples') }
  ),
  num(
    'tune.shortReserveMB',
    1536,
    'shortLane',
    'Short command: memory kept free',
    'Free memory that must remain after a short command starts.',
    { hw: true, min: 0, step: 256, unit: 'MB', ...panel('shortLaneReserveBytes', MB) }
  ),
  // ---- aprendizado de combinações ----
  bool(
    'brake.learn',
    true,
    'learning',
    'Learn mixes that hung',
    'Remember which commands hung the machine together.'
  ),
  num(
    'brake.knownSamples',
    2,
    'learning',
    'Runs that count as history',
    'Past runs that make the cost of a command known.',
    { min: 1, max: 100, step: 1, ...panel('brakeKnownSamples') }
  ),
  num(
    'brake.comboHalfLifeH',
    72,
    'learning',
    'Remember a mix for',
    'Half-life of a learned mix, in hours.',
    { min: 1, step: 24, unit: 'h' }
  ),
  num(
    'brake.comboMinWeight',
    0.5,
    'learning',
    'Weight that still blocks',
    'A mix whose weight fell below this no longer blocks.',
    { min: 0, max: 1, step: 0.1 }
  ),
  num(
    'brake.comboMaxWaitS',
    900,
    'learning',
    'Longest wait for a learned mix',
    'A command in such a mix waits at most this long.',
    { min: 10, step: 60, unit: 's' }
  ),
  num(
    'brake.comboMinCount',
    2,
    'learning',
    'Hangs before a mix is saved',
    'A mix is blocked only after it hung this many times.',
    { min: 1, step: 1 }
  ),
  text(
    'brake.comboIgnore',
    '^git\\b|^out:',
    'learning',
    'Never part of a mix (regex)',
    'Members that match are left out of a saved mix.',
    { regex: true }
  ),
  // ---- freio: empate na escolha de quem pausar ----
  num(
    'tune.victimMemStepMB',
    256,
    'brake',
    'Memory difference that ties',
    'When choosing what to pause, a smaller memory difference is a tie and the newest command wins.',
    { hw: true, min: 0, step: 64, unit: 'MB' }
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
  // ---- fora da fila ----
  bool(
    'brake.countOutside',
    true,
    'outside',
    'Count outside load',
    'Heavy work started outside the queue takes slots.'
  ),
  num(
    'brake.outsideShare',
    0.3,
    'outside',
    'Brake: queue share that counts',
    'Load from outside: the queue uses less than this share of the used memory and of the busy CPU.',
    { min: 0, max: 1, step: 0.05 }
  ),
  num(
    'tune.outsideCapShare',
    0.5,
    'outside',
    'Slots outside load can take',
    'Share of the slots that outside work may use.',
    { min: 0, max: 1, step: 0.05 }
  ),
  num(
    'tune.outsideCpuPct',
    50,
    'outside',
    'Heavy outside process: CPU',
    'A process using at least this CPU is heavy.',
    { min: 1, step: 5, unit: '%' }
  ),
  num(
    'tune.outsideMB',
    1000,
    'outside',
    'Heavy outside process: memory',
    'A process using at least this much memory is heavy.',
    { hw: true, min: 0, step: 100, unit: 'MB' }
  ),
  text(
    'tune.outPat',
    'qemu-system|CoreSimulator|launchd_sim|Simulator\\.app|simctl|xcodebuild|gradle|maestro|lighthouse|remotion|(?:^|/)emulator(?:64-\\S+)? |\\b(?:node|bun|c8|npx|pnpm)\\b.*(?:\\b(?:tsc|vitest|jest|mocha|eslint|oxlint|playwright|tsx|esbuild|next|vite)\\b|--test\\b|\\.test\\.[cm]?[jt]sx?|cobertura)|chrom\\S*.*--headless|headless_shell|cloud-firestore-emulator|cloud-storage-rules-runtime|firebase.*emulators|\\bpytest\\b',
    'outside',
    'Outside processes that count (regex)',
    'Command lines that match are heavy work outside the queue.',
    { regex: true }
  ),
  text(
    'tune.deliveryPauseRx',
    String.raw`\b(?:remotion|blender|ffmpeg|ensaio|rehearsal)\b|\b(?:(?:ba|z)?sh|python[\d.]*)\s+[^\s;&|]*(?:voice|tts)[^\s;&|]*\.(?:sh|py)\b|\b(?:_?pytest|unittest|cargo test|node\b[^\n;&|]*\s--test)(?!-)\b[^\n;&|]*`,
    'admission',
    'Pause for a priority job (regex)',
    'Renders, voice jobs, rehearsals and tests with no deadline that match are paused while a --priority job waits for room. Empty turns it off.',
    { regex: true }
  ),
  num(
    'tune.deliveryPauseS',
    0,
    'admission',
    'Longest pause for priority jobs',
    'Total time one job may stay paused for priority jobs. 0 uses its own typical duration.',
    { min: 0, step: 60, unit: 's' }
  )
]
