/**
 * GST and total calculation. Pure functions, integer paise only.
 * Taxes are computed per line so that mixed GST rates stay correct.
 */

export type CalcInputLine = {
  menuItemId: string;
  name: string;
  qty: number;
  unitPricePaise: number;
  gstRate: number;
  discountPaise?: number;
  variantName?: string | null;
  addons?: { name: string; pricePaise: number }[] | null;
  notes?: string | null;
};

export type CalcOptions = {
  gstEnabled: boolean;
  inclusive: boolean;
  orderDiscountPaise?: number;
};

export type CalculatedLine = CalcInputLine & {
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  taxPaise: number;
  totalPaise: number;
};

export type Totals = {
  lines: CalculatedLine[];
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  taxPaise: number;
  totalPaise: number;
  taxBreakup: { rate: number; taxablePaise: number; cgstPaise: number; sgstPaise: number }[];
};

function lineGross(line: CalcInputLine): number {
  const addons = (line.addons ?? []).reduce((sum, addon) => sum + addon.pricePaise, 0);
  return (line.unitPricePaise + addons) * line.qty;
}

/** Split an integer amount proportionally, giving the remainder to the largest share. */
function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);
  const shares = weights.map((w) => Math.floor((total * w) / sum));
  let remainder = total - shares.reduce((a, b) => a + b, 0);
  let index = weights.indexOf(Math.max(...weights));
  while (remainder > 0) {
    shares[index] += 1;
    remainder -= 1;
    index = (index + 1) % shares.length;
  }
  return shares;
}

export function computeTotals(inputLines: CalcInputLine[], options: CalcOptions): Totals {
  const lines = inputLines.filter((line) => line.qty > 0);
  const grosses = lines.map(lineGross);
  const orderDiscount = Math.max(0, options.orderDiscountPaise ?? 0);
  const allocations = allocate(orderDiscount, grosses);

  const breakup = new Map<number, { taxablePaise: number; taxPaise: number }>();

  const calculated: CalculatedLine[] = lines.map((line, index) => {
    const gross = grosses[index];
    const discount = Math.min(gross, (line.discountPaise ?? 0) + allocations[index]);
    const net = gross - discount;
    const rate = options.gstEnabled ? Math.max(0, line.gstRate || 0) : 0;

    let taxable = net;
    let tax = 0;
    if (rate > 0) {
      if (options.inclusive) {
        taxable = Math.round((net * 100) / (100 + rate));
        tax = net - taxable;
      } else {
        tax = Math.round((net * rate) / 100);
        taxable = net;
      }
    }

    if (rate > 0) {
      const bucket = breakup.get(rate) ?? { taxablePaise: 0, taxPaise: 0 };
      bucket.taxablePaise += taxable;
      bucket.taxPaise += tax;
      breakup.set(rate, bucket);
    }

    return {
      ...line,
      grossPaise: gross,
      discountPaise: discount,
      taxablePaise: taxable,
      taxPaise: tax,
      totalPaise: net + (options.inclusive ? 0 : tax),
    };
  });

  const subtotalPaise = grosses.reduce((a, b) => a + b, 0);
  const discountPaise = calculated.reduce((a, b) => a + b.discountPaise, 0);
  const taxablePaise = calculated.reduce((a, b) => a + b.taxablePaise, 0);
  const taxPaise = calculated.reduce((a, b) => a + b.taxPaise, 0);
  const totalPaise = calculated.reduce((a, b) => a + b.totalPaise, 0);

  const taxBreakup = Array.from(breakup.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([rate, bucket]) => ({
      rate,
      taxablePaise: bucket.taxablePaise,
      cgstPaise: Math.floor(bucket.taxPaise / 2),
      sgstPaise: bucket.taxPaise - Math.floor(bucket.taxPaise / 2),
    }));

  return { lines: calculated, subtotalPaise, discountPaise, taxablePaise, taxPaise, totalPaise, taxBreakup };
}

/** UPI deep link. Amount must be in rupees with two decimals. */
export function buildUpiUri(input: {
  upiId: string;
  merchantName: string;
  amountPaise: number;
  reference: string;
}): string {
  const amount = (input.amountPaise / 100).toFixed(2);
  const params = new URLSearchParams({
    pa: input.upiId,
    pn: input.merchantName || 'FRYZ',
    am: amount,
    cu: 'INR',
    tn: `Order ${input.reference}`,
    tr: input.reference,
  });
  return `upi://pay?${params.toString()}`;
}
