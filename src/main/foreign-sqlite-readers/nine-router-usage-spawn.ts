import type { NineRouterUsageProvider } from '../../shared/nine-router/nine-router-contract'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import { ForeignSqliteReaderClient } from './foreign-sqlite-reader-client'
import {
  FOREIGN_SQLITE_READER_ENTRY_FILENAME,
  locateForeignSqliteReaderEntry
} from './foreign-sqlite-reader-entry-path'

let client: Promise<ForeignSqliteReaderClient | null> | null = null

// Why: the entry is located with async fs, so polling the usage chip never stats on main.
async function createClient(): Promise<ForeignSqliteReaderClient | null> {
  const layout = currentWorkerEntryLayout(__dirname)
  const entry =
    layout.isPackaged && layout.resourcesPath
      ? resolveWorkerThreadEntryPath(layout, FOREIGN_SQLITE_READER_ENTRY_FILENAME)
      : await locateForeignSqliteReaderEntry(layout.moduleDir)
  return entry
    ? new ForeignSqliteReaderClient({
        workerFactory: () => spawnWorkerThread(entry, { name: 'orca-foreign-sqlite-reader' })
      })
    : null
}

/** Answers [] when the worker bundle is missing or the database cannot be read. */
export async function readNineRouterUsageProviders(
  dbPath: string,
  nowMs: number
): Promise<NineRouterUsageProvider[]> {
  client ??= createClient()
  return (await client)?.readNineRouterUsage(dbPath, nowMs) ?? []
}
