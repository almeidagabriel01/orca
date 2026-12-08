import { isWslGuestProcessAsync } from '../../../wsl/filesystem/wsl-guest-windows-drive-path'

/** Whether this host may switch agy's login: any non-Linux, or Linux outside WSL once probed. */
export function probeAntigravitySwitchHost(): () => boolean {
  let agyHost = process.platform !== 'linux'
  if (process.platform === 'linux') {
    void isWslGuestProcessAsync().then((wsl) => {
      agyHost = !wsl
    })
  }
  return () => agyHost
}
