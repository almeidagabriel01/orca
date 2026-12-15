/** Opens `fd` on `target` (an already-quoted path) and falls through, quietly, when the open fails.
 * macOS /bin/sh (bash 3.2) spins forever on any later `exit` after `command exec`, but there a plain
 * `exec` in a group falls through on failure. Every other shell keeps `command exec`: a plain `exec`
 * would end a POSIX shell. Neither form probes first, so a file removed mid-open cannot slip past. */
export function posixOpenFd(fd: number, operator: '<' | '>>' | '<>', target: string): string {
  const redirect = `${fd}${operator}${target}`
  return `{ if [ "$(uname -s 2>/dev/null)" = Darwin ]; then { exec ${redirect}; } 2>/dev/null; else { command exec ${redirect}; } 2>/dev/null; fi; }`
}
