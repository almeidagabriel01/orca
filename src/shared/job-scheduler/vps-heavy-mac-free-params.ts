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
    'At most this many mirrors per repo. 0 = from the Mac: its queue slots, within the total limit.',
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
    1024,
    'mac',
    'Largest local file sent with a job',
    'A file from /tmp or the home folder named in the command (bash /tmp/x.sh) goes with the job to the Mac, with its path changed there, up to this size. Bigger files, folders, outputs and anything the script cites that does not go keep the job on the VPS.',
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
    'macPrepRetries',
    6,
    'mac',
    'Retries of the Mac mirror',
    'If preparing the mirror fails (lock, network), the job keeps waiting on the VPS and tries the Mac again up to this many times. 0 tries once.',
    { min: 0, step: 1 }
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
    'A job that waits here for a resource (slot, CPU, memory, brake, measurement, slowness) goes to the Mac on its own when it ends earlier there, counting the mirror setup and the Mac duration of past runs. Off: only macMoveGroups.'
  ),
  bool(
    'macBack',
    true,
    'mac',
    'Bring jobs back from the Mac',
    'A job sent to the Mac that still waits in the Mac queue comes back here when this host has room and it ends earlier here. At most one trip there and one back per job.'
  ),
  num(
    'macBackDwellS',
    0,
    'mac',
    'Wait on the Mac before coming back',
    'How long a sent job must wait in the Mac queue before it can come back. 0 = twice the check interval, at least 60 s.',
    { min: 0, step: 10, unit: 's' }
  ),
  num(
    'macBackCheckS',
    30,
    'mac',
    'Mac queue check interval',
    'How often this host reads the Mac queue for a job it sent there.',
    { min: 5, step: 5, unit: 's' }
  ),
  num(
    'macProbeGapS',
    5,
    'mac',
    'Gap between Mac probes',
    'Waiting jobs probe the Mac one at a time, at most once per this interval, so they do not all open ssh at once.',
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
  )
]
