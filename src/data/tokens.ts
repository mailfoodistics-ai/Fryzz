import { first } from '@/db/client';
import { MAX_TOKENS_PER_DAY } from '@/lib/token';
import { getSetting, requireBusiness } from './settings';

/**
 * Token allocation.
 * One simple list per business day: 1, 2, 3 ... 999.
 * Each day starts again at 1, so the same token number can come back tomorrow.
 * Every order keeps its business_date, so reports and analytics stay correct.
 * The unique index is (business_id, business_date, token_no).
 */
export async function allocateToken(businessDate: string): Promise<number> {
  const business = await requireBusiness();
  const highest = await first<{ max_no: number | null }>(
    'SELECT MAX(token_no) AS max_no FROM orders WHERE business_id = ? AND business_date = ?',
    [business.id, businessDate],
  );
  const next = (highest?.max_no ?? 0) + 1;
  if (next > MAX_TOKENS_PER_DAY) {
    throw new Error(`All ${MAX_TOKENS_PER_DAY} tokens for today are used. Start a new day.`);
  }
  return next;
}

export async function getTokenPrefix(): Promise<string> {
  return getSetting<string>('token_prefix', 'T');
}
