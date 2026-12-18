import type { ParamDef } from './vps-heavy-param-types'
import { num, text } from './vps-heavy-param-types'

/** Mac livre usado de verdade: cópia de /tmp e do home, trava só para simulador, nova tentativa,
 *  VPS cheia vai ao Mac e aviso de job muito acima da estimativa (14/12/2026). */
export const MAC_FREE_PARAMS: ParamDef[] = [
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
  )
]
