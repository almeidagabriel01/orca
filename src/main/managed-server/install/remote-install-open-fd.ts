/** Opens `fd` on `target` (an already-quoted path) and falls through, quietly, when the open fails.
 * Not `command exec`: macOS /bin/sh (bash 3.2) spins forever on any later `exit`. A plain `exec`
 * would end a POSIX shell on failure, so a subshell probes the open first. */
export function posixOpenFd(fd: number, operator: '<' | '>>' | '<>', target: string): string {
  return `( : ${operator}${target} ) 2>/dev/null && exec ${fd}${operator}${target}`
}
