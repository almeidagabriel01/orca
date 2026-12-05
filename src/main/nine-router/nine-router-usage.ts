import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  NINE_ROUTER_BASE_URL,
  type NineRouterUsage
} from '../../shared/nine-router/nine-router-contract'
import { readNineRouterUsageProviders } from '../foreign-sqlite-readers/nine-router-usage-spawn'

const DB_FILE = '.9router/db/data.sqlite'
const UNREACHABLE: NineRouterUsage = { reachable: false, providers: [] }

async function routerIsUp(): Promise<boolean> {
  try {
    // Why: /api/health is public in 9router, so no API key is needed (or read) here.
    const res = await fetch(`${NINE_ROUTER_BASE_URL}/api/health`, {
      signal: AbortSignal.timeout(2000)
    })
    return res.status < 500
  } catch {
    return false
  }
}

/** /api/usage/* needs a dashboard login (the API key is refused), so usage comes from the database. */
export async function readNineRouterUsage(
  home: string = homedir(),
  now: Date = new Date()
): Promise<NineRouterUsage> {
  if (!(await routerIsUp())) {
    return UNREACHABLE
  }
  // Why: SQLite is synchronous, so the read runs in the foreign-database worker.
  const providers = await readNineRouterUsageProviders(join(home, DB_FILE), now.getTime())
  return { reachable: true, providers }
}
