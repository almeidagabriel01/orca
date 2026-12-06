import { parseAppSshPtyId } from '../../../../shared/remote-runtime/ssh/ssh-pty-id'
import type { TerminalProcessInspection as PtyProcessInspection } from '../../../../shared/terminal/pty/lifecycle/terminal-process-inspection'
import type { RuntimePtyController } from '../../terminal/lifecycle/runtime-pty-controller-contract'

export async function inspectLeafTerminalProcess(
  ptyController: RuntimePtyController,
  ptyId: string,
  terminalSelector: string,
  options?: { expectedIncarnationId?: string; scanChildProcesses?: boolean }
): Promise<PtyProcessInspection> {
  if (ptyController.inspectProcess) {
    // Preserve one-argument unfenced calls; providers may use arity to select legacy versus fenced inspection.
    const inspection =
      options === undefined
        ? await ptyController.inspectProcess(ptyId)
        : await ptyController.inspectProcess(ptyId, options)
    const evidence = inspection.foregroundProcessEvidence
    // The runtime handle is the request identity on this wire; keep the
    // host-owned leaf PTY id out of the client-facing comparison.
    const relayPtyId = parseAppSshPtyId(ptyId)?.relayPtyId
    const evidenceBelongsToLeaf =
      evidence !== undefined && (evidence.ptyId === ptyId || evidence.ptyId === relayPtyId)
    return evidenceBelongsToLeaf
      ? { ...inspection, foregroundProcessEvidence: { ...evidence, ptyId: terminalSelector } }
      : inspection
  }
  const foregroundProcess = await ptyController.getForegroundProcess(ptyId)
  const hasChildProcesses = (await ptyController.hasChildProcesses?.(ptyId)) ?? false
  return { foregroundProcess, hasChildProcesses }
}
