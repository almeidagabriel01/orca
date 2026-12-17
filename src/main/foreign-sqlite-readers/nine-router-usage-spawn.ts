import type { NineRouterUsageProvider } from '../../shared/nine-router/nine-router-contract'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import { ForeignSqliteReaderLane } from './foreign-sqlite-reader-lane'
import {
  FOREIGN_SQLITE_READER_ENTRY_FILENAME,
  locateForeignSqliteReaderEntry
} from './foreign-sqlite-reader-entry-path'
import { parseNineRouterUsageProviders } from './nine-router-usage-result'

let lane: Promise<ForeignSqliteReaderLane<NineRouterUsageProvider[]> | null> | null = null

// Why: the entry is located with async fs, so polling the usage chip never stats on main.
async function createLane(): Promise<ForeignSqliteReaderLane<NineRouterUsageProvider[]> | null> {
  const layout = currentWorkerEntryLayout(__dirname)
  const entry =
    layout.isPackaged && layout.resourcesPath
      ? resolveWorkerThreadEntryPath(layout, FOREIGN_SQLITE_READER_ENTRY_FILENAME)
      : await locateForeignSqliteReaderEntry(layout.moduleDir)
  if (!entry) {
    return null
  }
  const settings = ForeignSqliteReaderLane.settingsFactory({
    workerFactory: () => spawnWorkerThread(entry, { name: 'orca-foreign-sqlite-reader' })
  })
  return new ForeignSqliteReaderLane(
    'nineRouterUsage',
    parseNineRouterUsageProviders,
    () => [],
    settings('nineRouterUsage')
  )
}

/** Answers [] when the worker bundle is missing or the database cannot be read. */
export async function readNineRouterUsageProviders(
  dbPath: string,
  nowMs: number
): Promise<NineRouterUsageProvider[]> {
  lane ??= createLane()
  return (await lane)?.read(dbPath, (id) => ({ id, kind: 'nineRouterUsage', dbPath, nowMs })) ?? []
}
