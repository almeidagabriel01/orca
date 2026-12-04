import type { BrowserWindow } from 'electron'

/** Wires focus/show/restore to `onResume` and `closed` to `onClosed`; returns an idempotent detach. */
export function bindWindowResumeListeners(
  mainWindow: BrowserWindow,
  onResume: () => void,
  onClosed: (detach: () => void) => void
): () => void {
  // Replacing windows must also detach the old closed listener.
  const detach = (): void => {
    mainWindow.removeListener('focus', onResume)
    mainWindow.removeListener('show', onResume)
    mainWindow.removeListener('restore', onResume)
    mainWindow.removeListener('closed', closed)
  }
  const closed = (): void => onClosed(detach)
  mainWindow.on('focus', onResume)
  mainWindow.on('show', onResume)
  mainWindow.on('restore', onResume)
  mainWindow.on('closed', closed)
  return detach
}
