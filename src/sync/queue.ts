import { first, nowIso, run } from '@/db/client';
import { uuid } from '@/lib/ids';

export type QueueEntry = {
  id: string;
  entity_type: string;
  entity_id: string;
  op: string;
  payload: string | null;
  attempts: number;
  next_attempt_at: string;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

/**
 * Adds one compact, idempotent upload entry. Repeated changes to the same entity
 * are collapsed into a single row with the latest payload.
 */
export async function enqueue(entityType: string, entityId: string, op: 'upsert' | 'delete', payload: unknown): Promise<void> {
  const now = nowIso();
  const body = JSON.stringify(payload);
  const existing = await first<{ id: string }>(
    'SELECT id FROM sync_queue WHERE entity_type = ? AND entity_id = ? LIMIT 1',
    [entityType, entityId],
  );
  if (existing) {
    await run('UPDATE sync_queue SET payload=?, op=?, next_attempt_at=?, updated_at=?, attempts=0, last_error=NULL WHERE id=?', [
      body,
      op,
      now,
      now,
      existing.id,
    ]);
    return;
  }
  await run(
    `INSERT INTO sync_queue (id, entity_type, entity_id, op, payload, attempts, next_attempt_at, last_error, created_at, updated_at)
     VALUES (?,?,?,?,?,0,?,NULL,?,?)`,
    [uuid(), entityType, entityId, op, body, now, now, now],
  );
}

export async function pendingCount(): Promise<number> {
  const row = await first<{ n: number }>('SELECT COUNT(*) AS n FROM sync_queue');
  return row?.n ?? 0;
}
