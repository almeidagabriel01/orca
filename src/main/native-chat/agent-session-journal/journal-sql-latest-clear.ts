import type Database from '../../sqlite/sync-database'

// A switch's divider starts the new agent fresh, but the chat it hands on spans every agent.
export const SPANS_SWITCHES = `AND json_extract(payload_json,'$.body.agentSwitch') IS NULL`

export function latestClear(
  db: Database.Database,
  t: { sessionId: string; epoch: string },
  spans = ''
) {
  return db
    .prepare(`SELECT sequence FROM journal_items INDEXED BY journal_items_context_clear
      WHERE session_id=? AND epoch=? AND hidden=0 AND context_clear=1 ${spans} ORDER BY sequence DESC LIMIT 1`)
    .get(t.sessionId, t.epoch)
}
