export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Business date (Asia/Kolkata) as YYYY-MM-DD. */
export function istDate(date: Date = new Date()): string {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function istTime(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function prettyDate(dateString: string): string {
  const [y, m, d] = dateString.split('-').map(Number);
  if (!y || !m || !d) return dateString;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function prettyDateShort(dateString: string): string {
  const [y, m, d] = dateString.split('-').map(Number);
  if (!y || !m || !d) return dateString;
  return `${d} ${MONTHS[m - 1]}`;
}

export function weekdayName(dateString: string): string {
  const date = new Date(`${dateString}T00:00:00Z`);
  return DAYS[date.getUTCDay()];
}

export function prettyDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${prettyDate(istDate(date))} · ${istTime(date)}`;
}

export function prettyTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return istTime(date);
}

export function addDays(dateString: string, days: number): string {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00Z`).getTime();
  const b = new Date(`${to}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

export function monthStart(dateString: string): string {
  return `${dateString.slice(0, 7)}-01`;
}

export function money_ranges() {
  // placeholder removed
}
