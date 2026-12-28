import { pendingWrites } from '@/db/client';

/** The shape that the old sync screen still names. */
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
 * There is no offline queue any more.
 *
 * Every change lives in the cloud table `cloud_rows`: the sync sends each
 * changed row the moment a screen writes it, and Supabase Realtime brings it
 * to the other phones. So a write needs no second entry here.
 *
 * The function stays so the data modules keep one call after a write.
 */
export async function enqueue(
  _entityType: string,
  _entityId: string,
  _op: 'upsert' | 'delete',
  _payload: unknown,
): Promise<void> {
  // Nothing to queue. The row itself is the message.
}

/** Changes that this phone still has to send to the cloud. */
export async function pendingCount(): Promise<number> {
  return pendingWrites();
}
