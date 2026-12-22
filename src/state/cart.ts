import { create } from 'zustand';
import { computeTotals } from '@/lib/gst';

export type CartAddon = { name: string; pricePaise: number };

export type CartLine = {
  key: string;
  menuItemId: string;
  name: string;
  qty: number;
  unitPricePaise: number;
  gstRate: number;
  variantName?: string | null;
  addons?: CartAddon[] | null;
  notes?: string | null;
};

type Snapshot = { line: CartLine; index: number };

type CartState = {
  lines: CartLine[];
  discountPaise: number;
  customerName: string;
  notes: string;
  lastRemoved: Snapshot | null;
  add: (line: Omit<CartLine, 'key'>) => void;
  increment: (key: string) => void;
  decrement: (key: string) => void;
  remove: (key: string) => void;
  undoRemove: () => void;
  setNotesForLine: (key: string, notes: string) => void;
  setDiscount: (paise: number) => void;
  setCustomerName: (name: string) => void;
  setNotes: (notes: string) => void;
  hydrate: (input: { lines: CartLine[]; discountPaise?: number; customerName?: string; notes?: string }) => void;
  clear: () => void;
  count: () => number;
};

function lineKey(line: Omit<CartLine, 'key'>): string {
  const addons = (line.addons ?? []).map((addon) => addon.name).sort().join('|');
  return `${line.menuItemId}::${line.variantName ?? ''}::${addons}::${line.notes ?? ''}`;
}

export const useCart = create<CartState>()((set, get) => ({
  lines: [],
  discountPaise: 0,
  customerName: '',
  notes: '',
  lastRemoved: null,

  add: (incoming) => {
    const key = lineKey(incoming);
    const lines = [...get().lines];
    const index = lines.findIndex((line) => line.key === key);
    if (index >= 0) lines[index] = { ...lines[index], qty: lines[index].qty + 1 };
    else lines.push({ ...incoming, key, qty: incoming.qty || 1 });
    set({ lines });
  },
  increment: (key) => set({ lines: get().lines.map((line) => (line.key === key ? { ...line, qty: line.qty + 1 } : line)) }),
  decrement: (key) =>
    set({
      lines: get()
        .lines.map((line) => (line.key === key ? { ...line, qty: line.qty - 1 } : line))
        .filter((line) => line.qty > 0),
    }),
  remove: (key) => {
    const index = get().lines.findIndex((line) => line.key === key);
    if (index < 0) return;
    const line = get().lines[index];
    set({ lines: get().lines.filter((l) => l.key !== key), lastRemoved: { line, index } });
  },
  undoRemove: () => {
    const snapshot = get().lastRemoved;
    if (!snapshot) return;
    const lines = [...get().lines];
    lines.splice(Math.min(snapshot.index, lines.length), 0, snapshot.line);
    set({ lines, lastRemoved: null });
  },
  setNotesForLine: (key, notes) => set({ lines: get().lines.map((line) => (line.key === key ? { ...line, notes } : line)) }),
  setDiscount: (paise) => set({ discountPaise: Math.max(0, paise) }),
  setCustomerName: (customerName) => set({ customerName }),
  setNotes: (notes) => set({ notes }),
  hydrate: (input) =>
    set({
      lines: input.lines,
      discountPaise: input.discountPaise ?? 0,
      customerName: input.customerName ?? '',
      notes: input.notes ?? '',
      lastRemoved: null,
    }),
  clear: () => set({ lines: [], discountPaise: 0, customerName: '', notes: '', lastRemoved: null }),
  count: () => get().lines.reduce((sum, line) => sum + line.qty, 0),
}));

export function cartTotals(lines: CartLine[], discountPaise: number, gstEnabled: boolean, inclusive: boolean) {
  return computeTotals(
    lines.map((line) => ({
      menuItemId: line.menuItemId,
      name: line.name,
      qty: line.qty,
      unitPricePaise: line.unitPricePaise,
      gstRate: line.gstRate,
      variantName: line.variantName,
      addons: line.addons,
      notes: line.notes,
    })),
    { gstEnabled, inclusive, orderDiscountPaise: discountPaise },
  );
}
