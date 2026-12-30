import type { ParamDef } from './vps-heavy-param-types'
import { bool, num, text } from './vps-heavy-param-types'

/** Controle de docker exec, blindagem da faixa --lane fast e contenção de sobrecarga crítica / IO PSI. */
export const DOCKER_FAST_PARAMS: ParamDef[] = [
  num(
    'tune.dockerExecMaxPerContainer',
    2,
    'admission',
    'Docker exec: max per container',
    'Maximum concurrent docker exec jobs targeting the same container (scales with cores). 0 turns the cap off.',
    { hw: true, min: 0, step: 1 }
  ),
  text(
    'tune.dockerExecProtectRx',
    String.raw`\b(?:php-fpm|mysqld|mariadbd|postgres|redis-server|nginx|apache2|httpd|supervisord|s6-svscan|tini|dumb-init|systemd|init|sshd|cron|crond|docker-entrypoint)\b`,
    'reap',
    'Docker exec: protected container processes',
    'Main container processes that docker exec orphan cleanup never kills.',
    { regex: true }
  ),
  num(
    'tune.fastMaxS',
    120,
    'admission',
    'Fast lane: longest duration',
    'Commands with historical p50 above this are demoted from --lane fast to heavy; running fast jobs past this are reclassified as heavy.',
    { min: 0, step: 30, unit: 's' }
  ),
  text(
    'tune.fastDenyRx',
    String.raw`phpunit|artisan\s+test|playwright|\bportao\b|ci:local|check:changed|docker\s+exec\b.*(?:test|phpunit|pytest|vitest|jest|artisan)|(?:^|\s)(?:vitest|jest)\s+run(?:\s+--?\S+)*\s*$|pytest\s*$|xcodebuild|gradle\s+(?:test|check|assemble|build)|maestro|lighthouse|remotion`,
    'admission',
    'Fast lane: heavy patterns demoted',
    'Commands matching this pattern are automatically demoted from --lane fast to the heavy queue.',
    { regex: true }
  ),
  num(
    'tune.fastPressureCpuPsi',
    50,
    'admission',
    'Fast lane: CPU pressure limit',
    'CPU pressure (PSI some, %) from which --lane fast is capped to at most 1 lightweight job.',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  num(
    'tune.fastPressureLoadPerCore',
    2,
    'admission',
    'Fast lane: load per core limit',
    'Load per core from which --lane fast is capped to at most 1 lightweight job.',
    { min: 0.1, step: 0.1 }
  ),
  num(
    'tune.fastPressureIoPsi',
    10,
    'admission',
    'Fast lane: IO pressure limit',
    'Disk IO pressure (PSI some, %) from which --lane fast is capped to at most 1 lightweight job.',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  num(
    'tune.slowIoPsi',
    15,
    'admission',
    'Slow machine: IO pressure from',
    'Disk IO pressure (PSI some avg10/avg60, %) from which disk contention counts as a slow machine.',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  num(
    'tune.slowIoPsiOk',
    8,
    'admission',
    'Slow machine: IO pressure recovered below',
    'Below this disk IO pressure the machine counts as recovered from disk contention.',
    { min: 0, max: 100, step: 2, unit: '%' }
  ),
  num(
    'tune.critLoadPerCore',
    3,
    'brake',
    'Critical overload: load per core from',
    'Load per core that, together with critical CPU or IO pressure, immediately locks all new admissions (including fast lane and guaranteed minimum).',
    { min: 0.5, step: 0.5 }
  ),
  num(
    'tune.critCpuPsi',
    65,
    'brake',
    'Critical overload: CPU pressure from',
    'CPU pressure (PSI some, %) that confirms critical overload together with load per core.',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  num(
    'tune.critIoPsi',
    15,
    'brake',
    'Critical overload: IO pressure from',
    'Disk IO pressure (PSI some avg10/avg60, %) that confirms critical overload together with load per core.',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  num(
    'tune.critIoPsiAny',
    60,
    'brake',
    'Critical overload: IO pressure from any source',
    'Below this, disk IO pressure counts only when the queue does at least half of the disk writes. From this on it counts whoever writes.',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  num(
    'tune.critReliefAfterS',
    15,
    'brake',
    'Critical overload: fast relief after',
    'Seconds in critical overload before applying CPU relief (nice 19) to the newest non-sensitive heavy job.',
    { min: 0, step: 5, unit: 's' }
  ),
  num(
    'tune.critReliefGapS',
    15,
    'brake',
    'Critical overload: fast relief interval',
    'Seconds between additional relief steps while critical overload lasts.',
    { min: 5, step: 5, unit: 's' }
  ),
  num(
    'tune.critPauseAfterS',
    30,
    'brake',
    'Critical overload: pause after',
    'Seconds in sustained critical overload before pausing the lowest-priority non-sensitive job. 0 turns it off.',
    { min: 0, step: 10, unit: 's' }
  ),
  bool(
    'tune.spreadLimit',
    true,
    'brake',
    'Fan-out jobs: limit workers to their CPU share',
    'At start, node --test gets --test-concurrency and vitest gets VITEST_MAX_WORKERS equal to the job CPU share (estimate or cores ÷ heavy jobs running and waiting).'
  ),
  bool(
    'tune.cpuCap',
    true,
    'brake',
    'CPU quota on the job causing CPU queueing',
    'With a real CPU queue and jobs waiting, a job using more than its share gets CPUQuota equal to the share on its scope; removed when nobody waits. Needs cpu delegated to the user.'
  ),
  num(
    'tune.capTol',
    1.25,
    'brake',
    'CPU quota: tolerance over the share',
    'A job is capped only when its real CPU passes this many times its share.',
    { min: 1, step: 0.05 }
  ),
  num(
    'tune.capHoldS',
    60,
    'brake',
    'CPU quota: minimum hold',
    'The quota stays at least this long; after it, with idle cores, it rises even with jobs waiting.',
    { min: 0, step: 10, unit: 's' }
  ),
  bool(
    'tune.screenCap',
    false,
    'brake',
    'CPU quota: also on screen tests',
    'A wide screen test gives up only the cores the next heavy job needs, never below its share. It runs slower and may hit browser timeouts.'
  ),
  num(
    'tune.cpuFreeCores',
    0,
    'brake',
    'CPU quota: idle cores',
    'With this many idle cores no job gets the CPU quota; with twice as many the quota rises. 0 = an eighth of the cores, at least 1.',
    { min: 0, step: 0.5 }
  ),
  text(
    'tune.capBuildRx',
    '^(?:\\S*/)?(?:gradlew?|clang(?:\\+\\+)?(?:-\\d+)?|cmake|ninja|ndk-build|g?make|cargo|xcodebuild)(?:\\s|$)|org\\.gradle\\.(?:wrapper|launcher)|\\bexpo export\\b',
    'brake',
    'CPU quota: build processes (regex)',
    'A process in the job tree whose command line matches is a build: the job gets the CPU quota even when it is time-sensitive or has a container.',
    { regex: true }
  ),
  text(
    'tune.screenRx',
    String.raw`^\S*(?:node|bun|deno)(?:\s+\S+){0,6}?\s+\S*node_modules/\S*(?:playwright|cypress|detox|webdriverio|wdio)\b|^\S*/playwright/driver/|^(?:\S*/)?(?:[Cc]ypress|chromedriver|geckodriver|Xvfb|qemu-system-\S+|emulator(?:64-\S+)?)(?:\s|$)|maestro\.cli|/\.?maestro/(?:bin|lib)/`,
    'brake',
    'CPU quota: screen test processes (regex)',
    'A live process of the job whose command line matches is a real screen test (Playwright, Cypress, emulator): the job gets no CPU quota unless tune.screenCap is on.',
    { regex: true }
  ),
  num(
    'tune.critDoorLoadPerCore',
    6,
    'brake',
    'Critical overload: exception up to load per core',
    'When only CPU is overloaded and one or two queue jobs cause it, one short command and one --priority job may still start below this load per core. 0 turns the exception off.',
    { min: 0, step: 0.5 }
  ),
  num(
    'tune.procsPerJob',
    0,
    'admission',
    'Processes per heavy command',
    'Worker limit injected into each heavy command (node --test, vitest, gradle) and its CPU quota share. Automatic ceiling = (cores − 1) ÷ this; fast slots get the rest. 0 = from the machine (square root of the cores, at least 2).',
    { min: 0, step: 1 }
  ),
  text(
    'tune.endToEndGroupRx',
    String.raw`playwright|\be2e\b|cypress|detox|maestro`,
    'admission',
    'E2E: commands (regex)',
    'Commands matching this run in the "e2e" group; tune.endToEndMax says how many run together. Empty turns it off.',
    { regex: true }
  ),
  bool(
    'tune.fastReserve',
    false,
    'brake',
    'Reserve CPU for fast jobs in the cgroup',
    'Heavy jobs run in a sub-slice whose CPUQuota is ceiling × processes per command, so the rest stays for fast jobs. Turn on after measuring the new ceiling.'
  ),
  text(
    'tune.gradleDaemonRx',
    String.raw`GradleDaemon|KotlinCompileDaemon|org\.jetbrains\.kotlin\.daemon`,
    'brake',
    'Gradle and Kotlin daemons',
    'Daemons started outside the queue: idle ones (CPU below the outside threshold) never take a slot by memory alone. Queue builds run without a daemon.',
    { regex: true }
  ),
  text(
    'tune.oneProcRx',
    String.raw`(?:tsc|vue-tsc|tsgo|eslint|oxlint|oxfmt|prettier|biome|expo\s+lint)\b`,
    'admission',
    'One-process tools',
    'A command that only runs these tools (cd and echo around them are fine) goes to the fast lane without history and is never reclassified as heavy.',
    { regex: true }
  ),
  num(
    'tune.slowCpuMax',
    0,
    'admission',
    'Slowness holds only above this CPU',
    'Slowness, the CPU brake and the CPU queue hold a heavy job only when used CPU plus the job is above this (cores). 0 = the machine cores.',
    { min: 0, step: 1 }
  ),
  num(
    'tune.lsCacheS',
    3,
    'admission',
    'ls --json cache',
    'ls --json repeats the output from less than this ago without starting Python. 0 = off.',
    { min: 0, step: 1, unit: 's' }
  ),
  num(
    'tune.starveS',
    0,
    'admission',
    'Reserve for a starving first job',
    'The first job that waits for CPU, a slot or memory longer than this reserves the slot: new heavy jobs wait until it fits; one-process fast jobs still run. 0 = its typical duration.',
    { min: 0, step: 60, unit: 's' }
  ),
  num(
    'tune.starveCeilN',
    2,
    'admission',
    'Priority ceiling for a waiting job',
    'A normal job that waited this many times the starving limit starts before the next priority job; priority jobs that publish stay first. 0 = off.',
    { min: 0, step: 1 }
  ),
  num(
    'tune.prioReserveMaxS',
    3600,
    'admission',
    'Priority job: longest CPU reserve',
    'The first --priority job waiting for CPU holds back jobs that would delay it, for at most this long in a row. Jobs that end before it can start still run. 0 = off.',
    { min: 0, step: 300, unit: 's' }
  ),
  num(
    'tune.prioReserveGraceS',
    300,
    'admission',
    'Priority job: reserve grace',
    'When the job is this late and no running job explains the wait, its CPU reserve is released.',
    { min: 0, step: 60, unit: 's' }
  ),
  num(
    'tune.prioReservePauseS',
    600,
    'admission',
    'Priority job: pause between reserves',
    'After a reserve is released, the queue runs freely for this long before reserving again.',
    { min: 0, step: 60, unit: 's' }
  ),
  num(
    'tune.slowKeepCores',
    0,
    'admission',
    'Slow machine: guaranteed cores',
    'While the heavy jobs of the queue take fewer cores than this, slowness never holds a new one. 0 = guaranteed heavy jobs times processes per command.',
    { min: 0, step: 1 }
  ),
  bool(
    'tune.boxCount',
    true,
    'admission',
    'Containers: count for their job',
    'Linux: each job reaches Docker through its own socket, which records the containers it starts. Their CPU and memory count for that job. Off: they count as outside the queue.'
  ),
  bool(
    'tune.boxProof',
    false,
    'admission',
    'Containers: pause and stop with proof',
    'Also pauses the containers of a paused job and stops its orphan test containers. Off: containers are only counted, never paused or stopped.'
  )
]
