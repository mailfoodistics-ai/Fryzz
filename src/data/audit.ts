import { all, nowIso, run } from '@/db/client';
import { uuid } from '@/lib/ids';
import type { AuthUser } from './auth';

export type AuditRow = {
  id: string;
  business_id: string;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  details_json: string | null;
  created_at: string;
};

export async function logAudit(input: {
  businessId: string;
  actor?: Pick<AuthUser, 'id' | 'name'> | null;
  action: string;
  entityType?: string;
  entityId?: string;
  details?: unknown;
}): Promise<void> {
  await run(
    `INSERT INTO audit_logs (id, business_id, actor_id, actor_name, action, entity_type, entity_id, details_json, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      uuid(),
      input.businessId,
      input.actor?.id ?? null,
      input.actor?.name ?? null,
      input.action,
      input.entityType ?? null,
      input.entityId ?? null,
      input.details ? JSON.stringify(input.details) : null,
      nowIso(),
    ],
  );
}

export async function listAudit(limit = 100): Promise<AuditRow[]> {
  return all('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?', [limit]);
}
