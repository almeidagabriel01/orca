import type { ParamDef } from './vps-heavy-param-types'
import { bool, num, text } from './vps-heavy-param-types'

/** Mac livre usado de verdade: cópia de /tmp e do home, trava só para simulador, nova tentativa,
 *  VPS cheia vai ao Mac e aviso de job muito acima da estimativa (14/12/2026). */
export const MAC_FREE_PARAMS: ParamDef[] = [
  num('macMirrorDays', 7, 'mac', 'Days a mirror is kept', 'Older mirrors are removed.', {
    min: 1,
    step: 1,
    unit: 'days'
  }),
  num(
    'macMirrorKeep',
    0,
    'mac',
    'Mirrors per repo',
    'At most this many mirrors per repo. 0 = from the Mac: twice its queue slots, within the total limit.',
    { min: 0, step: 1 }
  ),
  num(
    'macMirrorMaxGB',
    0,
    'mac',
    'Total limit for mirrors',
    'Disk all mirrors may use together, counting only what removing them frees. Above it, the least recently used one that is idle is removed. 0 = the disk share below.',
    { min: 0, step: 5, unit: 'GB' }
  ),
  num(
    'macMirrorDiskShare',
    0.5,
    'mac',
    'Disk share for mirrors',
    'Automatic total limit: this share of the Mac disk that would be free without mirrors.',
    { min: 0.05, max: 1, step: 0.05 }
  ),
  num(
    'macCopyMaxKB',
    20480,
    'mac',
    'Largest local file sent with a job',
    'A file from outside the worktree, or ignored by git, that the command or its scripts use goes with the job to the Mac, with the paths changed there, up to this size. A larger one keeps the job on the VPS.',
    { min: 0, step: 64, unit: 'KB' }
  ),
  text(
    'macLockRx',
    'simctl|emulator|maestro|xcodebuild|detox|appium|\\badb\\b|expo run|flutter|fastlane',
    'mac',
    'Commands that wait for the Mac locks (regex)',
    'Only a command that matches waits for the simulator and emulator locks. Others go to the Mac even with a simulator on.',
    { regex: true }
  ),
  num(
    'macFolderMaxMB',
    20,
    'mac',
    'Largest folder sent with a job',
    'A folder the command or its scripts use goes with the job, with everything in it, up to this size.',
    { min: 1, step: 1, unit: 'MB' }
  ),
  num(
    'macBackMaxMB',
    50,
    'mac',
    'Largest result brought back',
    'Files the job writes on the Mac next to its script, or ignored by git, come back here up to this total. Above it the job runs here.',
    { min: 1, step: 5, unit: 'MB' }
  ),
  num(
    'macBadH',
    6,
    'mac',
    'Wait after a Mac environment failure',
    'A command that failed on the Mac because of its environment and passed here stays here for this long. Then it may go again.',
    { min: 0, step: 1, unit: 'h' }
  ),
  num(
    'macAgainS',
    300,
    'mac',
    'Wait after coming back from the Mac',
    'A job that came back from the Mac without a result waits this long here before it may go again. A job called back for room here is not called back again before this.',
    { min: 0, step: 30, unit: 's' }
  ),
  num(
    'macLateS',
    120,
    'mac',
    'Late to the Mac after',
    'A job that may go, waits longer than this and finds room on the Mac counts as a queue failure in the list.',
    { min: 0, step: 30, unit: 's' }
  ),
  num(
    'macPrepRetryMaxS',
    900,
    'mac',
    'Longest wait between Mac retries',
    'The wait between retries never grows past this, and the job never gives up the Mac.',
    { min: 1, step: 60, unit: 's' }
  ),
  num(
    'macPrepRetryS',
    30,
    'mac',
    'Wait before retrying the Mac',
    'Wait before the first retry; it doubles after each failure.',
    { min: 1, step: 5, unit: 's' }
  ),
  num(
    'macClientCpuPct',
    1,
    'mac',
    'Simulator client counts from this CPU',
    'A simulator or emulator client on the Mac (simctl, adb, xcodebuild, maestro) keeps jobs away only while it uses at least this much CPU. A client stopped for days, left behind by a test, does not. A booted simulator or emulator and the locks always count.',
    { min: 0, step: 1, unit: '%' }
  ),
  num(
    'tune.overrunFactor',
    2,
    'admission',
    'Job far above its estimate',
    'A job running longer than this many times its estimated p90 while others wait is flagged in the list and in brake.log; if the Mac is free and the job can go, the move command is suggested. It is never stopped. 0 turns this off.',
    { min: 0, step: 0.5, unit: 'x' }
  ),
  num(
    'tune.overrunLogS',
    900,
    'logs',
    'Repeat the overrun warning after',
    'Least time between two warnings about the same job in brake.log.',
    { min: 60, step: 60, unit: 's' }
  ),
  bool(
    'macMoveAll',
    true,
    'mac',
    'Send waiting jobs to the Mac',
    'When the Mac has room it takes, in one pass, every waiting job that can go and fits there. With a real forecast on both hosts, a job that ends earlier here stays. Off: only macMoveGroups.'
  ),
  bool(
    'macBack',
    true,
    'mac',
    'Bring jobs back from the Mac',
    'A job sent to the Mac that still waits in the Mac queue comes back here when this host has room, unless a real forecast says it ends earlier there. If the room is gone when it arrives, it may go again at once.'
  ),
  num(
    'macProbeGapS',
    5,
    'mac',
    'Gap between Mac passes',
    'How often this host asks the Mac what fits and decides, for all jobs at once, who goes and who comes back.',
    { min: 0, step: 1, unit: 's' }
  ),
  num(
    'tune.dockerPct',
    0.9,
    'mac',
    'Container memory: percentile',
    'Container memory of a job = this percentile of what past runs of the command (or of the same stack) used.',
    { min: 0.1, max: 1, step: 0.05 }
  ),
  num(
    'tune.dockerDefaultMB',
    1500,
    'mac',
    'Container memory without history',
    'Used for a job with containers when neither the command nor its stack was measured. Per part of the job.',
    { min: 0, step: 100, unit: 'MB' }
  ),
  num(
    'tune.dockerMarginMB',
    512,
    'mac',
    'Docker VM margin',
    'Memory kept free in the Docker VM of the Mac.',
    { min: 0, step: 128, unit: 'MB' }
  ),
  num(
    'tune.dockerStatS',
    30,
    'mac',
    'Gap between Docker readings',
    'How often the Mac reads docker stats while a job with containers runs.',
    { min: 5, step: 5, unit: 's' }
  ),
  text(
    'tune.dockerVmRx',
    String.raw`OrbStack Helper.* vmgr|com\.docker\.virtualization|com\.apple\.Virtualization\.VirtualMachine`,
    'mac',
    'Docker VM process (regex)',
    'macOS process of the Docker VM. What it does not hold yet counts as growth against the Mac memory.',
    { regex: true }
  ),
  num(
    'tune.oomSwapPct',
    20,
    'estimate',
    'Out of memory: least swap use',
    'Linux: a job killed by signal 9 with swap use below this was stopped, not out of memory, so its memory is not raised.',
    { min: 0, max: 100, step: 5, unit: '%' }
  ),
  num(
    'tune.endToEndMax',
    0,
    'admission',
    'E2E at the same time',
    'E2E jobs that run together on this host. 0 = from free cores, memory and Docker memory, and from the history. Simulator and emulator jobs always run one at a time.',
    { min: 0, step: 1 }
  ),
  bool(
    'tune.endToEndNeedProof',
    true,
    'admission',
    'E2E together: require proof',
    'More than one E2E only when the history shows that running together is not slower. The Mac default is off: free resources decide until the history shows slowness.'
  ),
  num(
    'tune.endToEndProofN',
    10,
    'admission',
    'E2E together: runs that prove it',
    'Runs made together, of tasks also measured alone, needed before the history decides.',
    { min: 1, step: 1 }
  ),
  num(
    'tune.endToEndSlowMax',
    1.25,
    'admission',
    'E2E together: slowest accepted',
    'One at a time when the median duration together is above this times the duration alone.',
    { min: 1, step: 0.05 }
  ),
  num(
    'tune.pairGraceS',
    600,
    'mac',
    'Job sent by another host: time without a sign',
    'If the connection drops, the job keeps running here while the host that sent it keeps asking about it. Without a sign for this long, the job stops.',
    { min: 60, step: 60, unit: 's' }
  )
]
