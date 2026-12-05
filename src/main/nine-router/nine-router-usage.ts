import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  NINE_ROUTER_UNREACHABLE,
  type NineRouterUsage
} from '../../shared/nine-router/nine-router-contract'
import { forgetNineRouterServed, recordNineRouterServed } from './nine-router-served-accounts'
import { readNineRouterKeyFile } from './nine-router-launch'
import { fetchNineRouterSummary } from './nine-router-summary'
import { readNineRouterUsageProviders } from '../foreign-sqlite-readers/nine-router-usage-spawn'

const DB_FILE = '.9router/db/data.sqlite'

async function routerIsUp(baseUrl: string): Promise<boolean> {
  try {
    // Why: /api/health is public in 9router, so no API key is needed (or read) here.
    const res = await fetch(`${baseUrl}/api/health`, {
      signal: AbortSignal.timeout(2000)
    })
    return res.status < 500
  } catch {
    return false
  }
}

/** Per-account limits come from /api/usage/summary (API key, read on the host only); when that is
 *  unavailable (older router, no key) usage falls back to the database. */
export async function readNineRouterUsage(
  baseUrl: string,
  /** How long its accounts count as served (native reads skipped); null when that is off. */
  serveFor: { ttlMs: number } | null,
  home: string = homedir(),
  now: Date = new Date()
): Promise<NineRouterUsage> {
  if (!(await routerIsUp(baseUrl))) {
    forgetNineRouterServed()
    return NINE_ROUTER_UNREACHABLE
  }
  const summary = await fetchNineRouterSummary(await readNineRouterKeyFile(home), baseUrl)
  if (summary) {
    if (serveFor) {
      recordNineRouterServed(summary.accounts, now.getTime(), serveFor.ttlMs)
    } else {
      forgetNineRouterServed()
    }
    return { reachable: true, providers: [], ...summary }
  }
  // Why: SQLite is synchronous, so the read runs in the foreign-database worker.
  const providers = await readNineRouterUsageProviders(join(home, DB_FILE), now.getTime())
  return { reachable: true, providers, accounts: [], maxUtilization: null }
}
