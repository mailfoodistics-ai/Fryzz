import { first, all, run, nowIso } from '@/db/client';
import { uuid } from '@/lib/ids';

export type Business = {
  id: string;
  name: string;
  cart_name: string | null;
  logo_uri: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  landmark: string | null;
  maps_url: string | null;
  latitude: string | null;
  longitude: string | null;
  created_at: string;
  updated_at: string;
};

export type UpiAccount = {
  id: string;
  upiId: string;
  merchantName: string;
  enabled: boolean;
};

export type UpiSettings = {
  accounts: UpiAccount[];
  selectedId: string | null;
  // Derived for backward compatibility: the currently selected/enabled account.
  upiId: string;
  merchantName: string;
  enabled: boolean;
};

export type PrinterSettings = {
  name: string | null;
  address: string | null;
  /** true = read the paper width from the printer name. Missing means auto. */
  autoPaper?: boolean;
  paperWidth: 58 | 80;
  fontSize: 'small' | 'normal' | 'large';
  autoPrintToken: boolean;
  autoPrintBill: boolean;
  connected: boolean;
};

export type ReceiptSettings = {
  headerNote: string;
  footerNote: string;
  thankYou: string;
  showGst: boolean;
  showAddress: boolean;
  showPhone: boolean;
  showInvoiceNo: boolean;
  showQr: boolean;
};

export type SyncSettings = {
  baseUrl: string | null;
  token: string | null;
  publicBaseUrl: string | null;
};

export const SETTING_KEYS = {
  WORKFLOW: 'workflow',
  UPI: 'upi',
  PRINTER: 'printer',
  RECEIPT: 'receipt',
  SYNC: 'sync',
  TOKEN_PREFIX: 'token_prefix',
  GST_INCLUSIVE: 'gst_inclusive',
  BUSINESS_HOURS: 'business_hours',
  DEMO: 'demo_mode',
} as const;

export async function getBusiness(): Promise<Business | null> {
  return first<Business>('SELECT * FROM businesses ORDER BY created_at LIMIT 1');
}

export async function requireBusiness(): Promise<Business> {
  const business = await getBusiness();
  if (!business) throw new Error('Business not configured. Complete setup first.');
  return business;
}

export async function saveBusiness(patch: Partial<Business>): Promise<void> {
  const business = await requireBusiness();
  const merged = { ...business, ...patch, updated_at: nowIso() };
  await run(
    `UPDATE businesses SET name=?, cart_name=?, logo_uri=?, phone=?, email=?, address=?, landmark=?, maps_url=?, latitude=?, longitude=?, updated_at=? WHERE id=?`,
    [
      merged.name,
      merged.cart_name,
      merged.logo_uri,
      merged.phone,
      merged.email,
      merged.address,
      merged.landmark,
      merged.maps_url,
      merged.latitude,
      merged.longitude,
      merged.updated_at,
      business.id,
    ],
  );
}

export async function createBusiness(input: {
  name: string;
  cartName?: string | null;
  logoUri?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  landmark?: string | null;
  mapsUrl?: string | null;
  latitude?: string | null;
  longitude?: string | null;
}): Promise<Business> {
  const now = nowIso();
  const id = uuid();
  await run(
    `INSERT INTO businesses (id, name, cart_name, logo_uri, phone, email, address, landmark, maps_url, latitude, longitude, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      input.name,
      input.cartName ?? null,
      input.logoUri ?? null,
      input.phone ?? null,
      input.email ?? null,
      input.address ?? null,
      input.landmark ?? null,
      input.mapsUrl ?? null,
      input.latitude ?? null,
      input.longitude ?? null,
      now,
      now,
    ],
  );
  await run('INSERT OR IGNORE INTO gst_settings (business_id) VALUES (?)', [id]);
  return (await getBusiness())!;
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await first<{ value: string | null }>('SELECT value FROM business_settings WHERE key = ? ORDER BY updated_at DESC LIMIT 1', [key]);
  if (!row?.value) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  // A new phone has no shop row yet, and the login must still save the session
  // and the chosen cloud workspace. Such early settings use an empty shop id
  // and are read back by key alone.
  const business = await getBusiness();
  await run(
    `INSERT INTO business_settings (business_id, key, value, updated_at) VALUES (?,?,?,?)
     ON CONFLICT(business_id, key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
    [business?.id ?? '', key, JSON.stringify(value), nowIso()],
  );
}

export const DEFAULT_UPI: UpiSettings = { accounts: [], selectedId: null, upiId: '', merchantName: '', enabled: false };

export const DEFAULT_PRINTER: PrinterSettings = {
  name: null,
  address: null,
  autoPaper: true,
  paperWidth: 58,
  fontSize: 'normal',
  autoPrintToken: false,
  autoPrintBill: false,
  connected: false,
};

export const DEFAULT_RECEIPT: ReceiptSettings = {
  headerNote: '',
  footerNote: 'Prices include applicable taxes unless stated.',
  thankYou: 'Thank you! Visit again.',
  showGst: true,
  showAddress: true,
  showPhone: true,
  showInvoiceNo: true,
  showQr: true,
};

export const DEFAULT_SYNC: SyncSettings = { baseUrl: null, token: null, publicBaseUrl: null };

export async function getUpiSettings(): Promise<UpiSettings> {
  const raw = await getSetting<any>(SETTING_KEYS.UPI, DEFAULT_UPI);
  // Migrate old single-account format.
  if (raw && !Array.isArray(raw.accounts)) {
    const acc: UpiAccount = {
      id: 'legacy',
      upiId: raw.upiId ?? '',
      merchantName: raw.merchantName ?? '',
      enabled: !!raw.enabled,
    };
    const accounts = acc.upiId ? [acc] : [];
    const selectedId = accounts.length ? accounts[0].id : null;
    const sel = accounts.find((a) => a.id === selectedId) ?? accounts[0];
    return {
      accounts,
      selectedId,
      upiId: sel?.upiId ?? '',
      merchantName: sel?.merchantName ?? '',
      enabled: !!sel?.enabled,
    };
  }
  const accounts: UpiAccount[] = (raw?.accounts ?? []).map((a: any) => ({
    id: a.id ?? String(Math.random()),
    upiId: a.upiId ?? '',
    merchantName: a.merchantName ?? '',
    enabled: !!a.enabled,
  }));
  const selectedId = raw?.selectedId ?? (accounts.length ? accounts[0].id : null);
  const sel = accounts.find((a) => a.id === selectedId) ?? accounts.find((a) => a.enabled) ?? accounts[0];
  return {
    accounts,
    selectedId,
    upiId: sel?.upiId ?? '',
    merchantName: sel?.merchantName ?? '',
    enabled: !!sel?.enabled,
  };
}

export async function getPrinterSettings(): Promise<PrinterSettings> {
  return getSetting<PrinterSettings>(SETTING_KEYS.PRINTER, DEFAULT_PRINTER);
}

export async function getReceiptSettings(): Promise<ReceiptSettings> {
  return getSetting<ReceiptSettings>(SETTING_KEYS.RECEIPT, DEFAULT_RECEIPT);
}

export async function getSyncSettings(): Promise<SyncSettings> {
  return getSetting<SyncSettings>(SETTING_KEYS.SYNC, DEFAULT_SYNC);
}

export async function getWorkflow(): Promise<'immediate' | 'postpaid'> {
  return getSetting<'immediate' | 'postpaid'>(SETTING_KEYS.WORKFLOW, 'immediate');
}

export type GstSettings = {
  business_id: string;
  enabled: number;
  gstin: string | null;
  inclusive: number;
  cgst_rate: number;
  sgst_rate: number;
  igst_rate: number;
  invoice_prefix: string;
  next_invoice_no: number;
  place_of_supply: string | null;
};

export async function getGstSettings(): Promise<GstSettings | null> {
  return first<GstSettings>('SELECT * FROM gst_settings LIMIT 1');
}

export async function saveGstSettings(patch: Partial<GstSettings>): Promise<void> {
  const current = await getGstSettings();
  if (!current) return;
  const merged = { ...current, ...patch };
  await run(
    `UPDATE gst_settings SET enabled=?, gstin=?, inclusive=?, cgst_rate=?, sgst_rate=?, igst_rate=?, invoice_prefix=?, next_invoice_no=?, place_of_supply=? WHERE business_id=?`,
    [
      merged.enabled,
      merged.gstin,
      merged.inclusive,
      merged.cgst_rate,
      merged.sgst_rate,
      merged.igst_rate,
      merged.invoice_prefix,
      merged.next_invoice_no,
      merged.place_of_supply,
      merged.business_id,
    ],
  );
}

export async function listSettings(): Promise<{ key: string; value: string | null }[]> {
  return all('SELECT key, value FROM business_settings ORDER BY key');
}

export async function getBusinessHours(): Promise<{ open: string; close: string }> {
  return getSetting('business_hours', { open: '10:00', close: '23:00' });
}
