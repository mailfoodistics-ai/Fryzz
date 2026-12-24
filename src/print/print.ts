import { getGstSettings, getPrinterSettings, getReceiptSettings, getSyncSettings, getUpiSettings, requireBusiness } from '@/data/settings';
import { getOrder, issueInvoice, markPrinted, orderItems, orderPayments } from '@/data/orders';
import { computeTotals } from '@/lib/gst';
import { buildEscPos } from './escpos';
import { buildBillReceipt, buildTokenReceipt, renderText, type ReceiptContext, type ReceiptNode } from './templates';
import { detectPaperWidth, printBytes, printerCapability } from './transport';
import type { PrinterSettings } from '@/data/settings';

/** Auto mode takes the width from the printer name. Manual mode uses the saved width. */
export function resolvedPaperWidth(printer: PrinterSettings): 58 | 80 {
  return printer.autoPaper === false ? printer.paperWidth : detectPaperWidth(printer.name, printer.paperWidth);
}

export function publicOrderUrl(qrToken: string, publicBaseUrl: string | null | undefined): string | null {
  if (!publicBaseUrl) return null;
  return `${publicBaseUrl.replace(/\/$/, '')}/o/${qrToken}`;
}

export async function buildReceiptContext(orderId: string): Promise<ReceiptContext> {
  const business = await requireBusiness();
  const order = await getOrder(orderId);
  if (!order) throw new Error('Order not found.');
  const items = await orderItems(orderId);
  const payments = await orderPayments(orderId);
  const receipt = await getReceiptSettings();
  const upi = await getUpiSettings();
  const gst = await getGstSettings();
  const printer = await getPrinterSettings();
  const sync = await getSyncSettings();

  const totals = computeTotals(
    items.map((item) => ({
      menuItemId: item.menu_item_id,
      name: item.name,
      qty: item.qty,
      unitPricePaise: item.unit_price_paise,
      gstRate: item.gst_rate,
    })),
    { gstEnabled: !!gst?.enabled, inclusive: !!gst?.inclusive, orderDiscountPaise: order.discount_paise },
  );

  return {
    business,
    order,
    items,
    payments,
    receipt,
    gstEnabled: !!gst?.enabled,
    gstin: gst?.gstin ?? null,
    taxBreakup: totals.taxBreakup,
    publicUrl: publicOrderUrl(order.qr_token, sync.publicBaseUrl),
    upiId: upi.enabled ? upi.upiId : null,
    paperWidth: resolvedPaperWidth(printer),
  };
}

export function receiptNodes(ctx: ReceiptContext, template: 'token' | 'bill'): ReceiptNode[] {
  return template === 'token' ? buildTokenReceipt(ctx) : buildBillReceipt(ctx);
}

export function receiptPreviewText(ctx: ReceiptContext, template: 'token' | 'bill'): string {
  const nodes = receiptNodes(ctx, template);
  return renderText(nodes, ctx.paperWidth === 80 ? 48 : 32);
}

/** No printer, or the printer will not answer. The bill still shows on screen. */
export const CONNECT_PRINTER = 'Please connect printer.';

/** A Bluetooth printer that does not answer must not freeze the bill screen. */
const PRINT_TIMEOUT_MS = 15_000;

async function withTimeout<T>(work: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const guard = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), PRINT_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, guard]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Prints a token or bill. Safe to call repeatedly: reprints never create a
 * new transaction or a new invoice. With no printer the bill shows on screen
 * and the result asks for a printer.
 */
export async function printOrder(
  orderId: string,
  template: 'token' | 'bill',
): Promise<{ printed: boolean; reason?: string; preview: string }> {
  const ctx = await buildReceiptContext(orderId);
  const printer = await getPrinterSettings();
  const preview = receiptPreviewText(ctx, template);

  if (template === 'bill' && ctx.order.status !== 'cancelled') {
    await issueInvoice(orderId);
  }

  if (printerCapability() !== 'native') {
    return {
      printed: false,
      reason: 'No Bluetooth printer is linked in this build. The receipt preview is ready to share.',
      preview,
    };
  }
  if (!printer.address) {
    return { printed: false, reason: CONNECT_PRINTER, preview };
  }

  const bytes = buildEscPos(receiptNodes(ctx, template), ctx.paperWidth);
  const result = await withTimeout(printBytes(bytes, printer.address), { printed: false, reason: CONNECT_PRINTER });
  if (result.printed) await markPrinted(orderId);
  return { ...result, preview };
}
