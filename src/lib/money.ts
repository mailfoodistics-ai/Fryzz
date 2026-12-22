/**
 * Money is stored as integer paise. Never use floating point for amounts.
 */

export const PAISE = 100;

export function rupeesToPaise(input: string | number): number {
  if (typeof input === 'number') return Math.round(input * PAISE);
  const clean = input.replace(/[₹,\s]/g, '');
  if (!clean || clean === '.' || clean === '-') return 0;
  const negative = clean.startsWith('-');
  const [whole, fraction = ''] = clean.replace('-', '').split('.');
  const safeWhole = whole === '' ? 0 : parseInt(whole, 10);
  const safeFraction = parseInt((fraction + '00').slice(0, 2), 10);
  const paise = safeWhole * PAISE + (Number.isFinite(safeFraction) ? safeFraction : 0);
  return negative ? -paise : paise;
}

export function formatPaise(paise: number, options?: { symbol?: boolean }): string {
  const showSymbol = options?.symbol !== false;
  const value = Math.round(paise);
  const negative = value < 0;
  const abs = Math.abs(value);
  const whole = Math.floor(abs / PAISE);
  const fraction = abs % PAISE;
  const grouped = whole.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  const text = `${grouped}.${String(fraction).padStart(2, '0')}`;
  return `${negative ? '-' : ''}${showSymbol ? '₹' : ''}${text}`;
}

/** Short form for dashboards: ₹12.4k */
export function formatPaiseShort(paise: number): string {
  const value = paise / PAISE;
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  if (abs >= 10000) return `${sign}₹${(abs / 1000).toFixed(1)}k`;
  return `${sign}₹${abs.toFixed(0)}`;
}

/** Format a quantity in milli-units (thousandths) without trailing zeros. */
export function formatMilli(value: number): string {
  const whole = value / 1000;
  return whole.toLocaleString('en-IN', { maximumFractionDigits: 3 });
}

export function percentOf(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}
