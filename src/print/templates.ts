import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { prettyDate, prettyTime } from '@/lib/dates';
import type { Order, OrderItem, Payment } from '@/data/orders';
import { pickFunLine } from './lines';
import type { Business, ReceiptSettings } from '@/data/settings';

export type ReceiptContext = {
  business: Business;
  order: Order;
  items: OrderItem[];
  payments: Payment[];
  receipt: ReceiptSettings;
  gstEnabled: boolean;
  gstin?: string | null;
  taxBreakup?: { rate: number; taxablePaise: number; cgstPaise: number; sgstPaise: number }[];
  publicUrl?: string | null;
  /** The UPI ID saved in the phone database. Printed on the bill. */
  upiId?: string | null;
  paperWidth: 58 | 80;
};

export type LineAlign = 'left' | 'center' | 'right';

export type ReceiptNode =
  | { type: 'brand'; text?: string }
  | { type: 'text'; text: string; align?: LineAlign; emphasis?: 'normal' | 'bold' | 'big' | 'huge'; muted?: boolean }
  | { type: 'row'; left: string; right: string; bold?: boolean; muted?: boolean }
  | { type: 'divider' }
  | { type: 'space'; size?: number }
  | { type: 'qr'; value: string; caption?: string }
  | { type: 'ornament' }
  | { type: 'note'; text: string; align?: LineAlign };

/** Splits a long line into paper-width lines, so the text never runs off. */
function wrapText(text: string, width: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) current = word;
    else if (`${current} ${word}`.length <= width) current = `${current} ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** A random fun line, wrapped to the paper. It replaces the old QR block. */
function funLineNodes(paperWidth: 58 | 80): ReceiptNode[] {
  const nodes: ReceiptNode[] = [{ type: 'ornament' }];
  for (const text of wrapText(pickFunLine(), receiptWidth(paperWidth) - 2)) {
    nodes.push({ type: 'text', text, align: 'center' });
  }
  nodes.push({ type: 'space', size: 1 });
  return nodes;
}

const pad = (value: string, width: number) => value.padEnd(width).slice(0, width);

/** The shop name printed big at the top. It comes from the phone database. */
function brandText(ctx: ReceiptContext): string {
  const name = (ctx.business.cart_name || ctx.business.name || '').trim();
  return name || 'FRYZ';
}

/**
 * The brand node already prints the shop name, so the other header lines show
 * only when they add something new. This keeps the receipt header to one name.
 */
function brandLine(brand: string, name?: string | null, cartName?: string | null): ReceiptNode[] {
  const clean = (value?: string | null) => (value ?? '').trim();
  const shop = clean(name);
  const cart = clean(cartName);
  const same = (value: string) => value.toLowerCase() === brand.toLowerCase();
  const nodes: ReceiptNode[] = [];
  if (shop && !same(shop)) {
    nodes.push({ type: 'text', text: shop, align: 'center', emphasis: 'big' });
  }
  if (cart && !same(cart) && cart.toLowerCase() !== shop.toLowerCase()) {
    nodes.push({ type: 'text', text: cart, align: 'center', muted: true });
  }
  return nodes;
}

/**
 * TOKEN TEMPLATE - deliberately minimal.
 * Shop name, big token number, one fun line and the time only.
 */
export function buildTokenReceipt(ctx: ReceiptContext): ReceiptNode[] {
  const brand = brandText(ctx);
  const header = brandLine(brand, ctx.business.name, ctx.business.cart_name);
  const nodes: ReceiptNode[] = [
    { type: 'brand', text: brand },
    ...header,
    { type: 'space', size: 2 },
    { type: 'text', text: 'TOKEN', align: 'center', emphasis: 'normal', muted: true },
    { type: 'text', text: formatToken(ctx.order.token_no), align: 'center', emphasis: 'huge' },
    { type: 'space', size: 2 },
  ];
  nodes.push(...funLineNodes(ctx.paperWidth));
  nodes.push({ type: 'text', text: prettyTime(ctx.order.created_at), align: 'center', muted: true });
  return nodes;
}

/** FINAL BILL TEMPLATE - complete invoice. */
export function buildBillReceipt(ctx: ReceiptContext): ReceiptNode[] {
  const { business, order, items, receipt } = ctx;
  const brand = brandText(ctx);
  const nodes: ReceiptNode[] = [
    { type: 'brand', text: brand },
    ...brandLine(brand, business.name, business.cart_name),
  ];
  if (receipt.showAddress && (business.address || business.landmark)) {
    nodes.push({ type: 'text', text: [business.address, business.landmark].filter(Boolean).join(', '), align: 'center', muted: true });
  }
  if (receipt.showPhone && business.phone) nodes.push({ type: 'text', text: business.phone, align: 'center', muted: true });
  if (ctx.gstEnabled && ctx.gstin) nodes.push({ type: 'text', text: `GSTIN: ${ctx.gstin}`, align: 'center', muted: true });
  if (receipt.headerNote) nodes.push({ type: 'text', text: receipt.headerNote, align: 'center' });
  nodes.push({ type: 'divider' });
  // A paid order is a bill even while the kitchen still has it open.
  const settled = order.status === 'completed' || order.payment_status === 'paid';
  // The token is the first thing the customer looks for, so it sits in the
  // middle of the paper in large type.
  nodes.push({ type: 'text', text: 'TOKEN', align: 'center', muted: true });
  nodes.push({ type: 'text', text: formatToken(order.token_no), align: 'center', emphasis: 'huge' });
  nodes.push({ type: 'text', text: settled ? 'BILL' : 'ESTIMATE', align: 'center', emphasis: 'bold' });
  if (receipt.showInvoiceNo && order.invoice_no) nodes.push({ type: 'row', left: 'Invoice', right: order.invoice_no, muted: true });
  nodes.push({ type: 'row', left: prettyDate(order.business_date), right: prettyTime(order.created_at), muted: true });
  nodes.push({ type: 'divider' });

  for (const item of items) {
    const label = item.variant_name ? `${item.name} (${item.variant_name})` : item.name;
    nodes.push({ type: 'row', left: `${item.qty} × ${label}`, right: formatPaise(item.line_total_paise - item.tax_paise, { symbol: false }) });
    if (item.notes) nodes.push({ type: 'text', text: `  ${item.notes}`, muted: true });
  }

  nodes.push({ type: 'divider' });
  nodes.push({ type: 'row', left: 'Subtotal', right: formatPaise(order.subtotal_paise) });
  if (order.discount_paise > 0) nodes.push({ type: 'row', left: 'Discount', right: `-${formatPaise(order.discount_paise)}` });
  if (ctx.gstEnabled) {
    for (const bucket of ctx.taxBreakup ?? []) {
      nodes.push({ type: 'row', left: `CGST ${bucket.rate / 2}%`, right: formatPaise(bucket.cgstPaise), muted: true });
      nodes.push({ type: 'row', left: `SGST ${bucket.rate / 2}%`, right: formatPaise(bucket.sgstPaise), muted: true });
    }
    if (!ctx.taxBreakup?.length && order.tax_paise > 0) nodes.push({ type: 'row', left: 'GST', right: formatPaise(order.tax_paise), muted: true });
  }
  nodes.push({ type: 'row', left: 'TOTAL', right: formatPaise(order.total_paise), bold: true });
  nodes.push({
    type: 'row',
    left: 'Payment',
    right: `${ctx.payments.filter((p) => p.method !== 'refund').map((p) => p.method.toUpperCase()).join(' + ') || 'PENDING'} · ${order.payment_status.replace('_', ' ')}`,
    muted: true,
  });
  if (order.paid_paise - order.refunded_paise < order.total_paise) {
    nodes.push({ type: 'row', left: 'Balance due', right: formatPaise(order.total_paise - (order.paid_paise - order.refunded_paise)), bold: true });
  }
  // The UPI ID comes from the phone database, so a new ID in More shows here.
  // It prints only when the customer paid by UPI. A cash bill shows no UPI ID.
  const paidByUpi = ctx.payments.some((payment) => payment.method === 'upi');
  if (paidByUpi && (ctx.upiId ?? '').trim()) {
    nodes.push({ type: 'row', left: 'UPI', right: (ctx.upiId ?? '').trim(), muted: true });
  }
  nodes.push({ type: 'divider' });
  nodes.push(...funLineNodes(ctx.paperWidth));
  if (business.maps_url) nodes.push({ type: 'text', text: business.maps_url, align: 'center', muted: true });
  nodes.push({ type: 'text', text: receipt.thankYou, align: 'center', emphasis: 'bold' });
  if (receipt.footerNote) nodes.push({ type: 'text', text: receipt.footerNote, align: 'center', muted: true });
  return nodes;
}

/** Plain text rendering, used by the preview and by the ESC/POS builder. */
export function renderText(nodes: ReceiptNode[], width = 32): string {
  const out: string[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case 'brand':
        out.push(center(node.text ?? 'FRYZ', width));
        break;
      case 'text':
        out.push(node.align === 'center' ? center(node.text, width) : pad(node.text, width));
        break;
      case 'row':
        out.push(`${node.left}${' '.repeat(Math.max(1, width - node.left.length - node.right.length))}${node.right}`);
        break;
      case 'divider':
        out.push('-'.repeat(width));
        break;
      case 'space':
        out.push('');
        break;
      case 'qr':
        out.push(center('[QR CODE]', width), center(node.caption ?? '', width));
        break;
      case 'ornament':
        out.push(center('*  *  *', width));
        break;
      case 'note':
        out.push(node.text);
        break;
    }
  }
  return out.join('\n');
}

function center(text: string, width: number): string {
  if (text.length >= width) return text;
  const left = Math.floor((width - text.length) / 2);
  return `${' '.repeat(left)}${text}`;
}

export function receiptWidth(paperWidth: 58 | 80): number {
  return paperWidth === 80 ? 48 : 32;
}
