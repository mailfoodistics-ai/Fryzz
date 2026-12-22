/** Tokens are 3 digits per day: 001, 002 ... 999. They start again each day. */
export const TOKEN_DIGITS = 3;
export const MAX_TOKENS_PER_DAY = 999;

/** Show a token as 3 digits, for example 7 becomes "007". */
export function formatToken(token: number | null | undefined): string {
  if (typeof token !== 'number' || !Number.isFinite(token)) return '---';
  return String(token).padStart(TOKEN_DIGITS, '0');
}
