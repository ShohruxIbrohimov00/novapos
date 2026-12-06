import type { Unit } from '@/lib/products';

export { isWeight, UNIT_SHORT, WEIGHT_UNITS } from '@/lib/products';
export type { Product, Unit } from '@/lib/products';

export interface CartItem {
  id: number;            // product id
  name: string;
  unit: Unit;
  price: number;         // sotuv narxi (1 birlik)
  qty: number;           // vaznli tovarda 0 bo'lishi mumkin — miqdor kutilmoqda
  /** Vaznli tovar summa bo'yicha kiritilgan bo'lsa — aniq summa */
  fixedTotal?: number;
  stock: number;
  /** Qator chegirmasi, so'mda */
  discount?: number;
}

/** Chek chegirmasi: foizda yoki so'mda */
export interface CartDiscount { kind: 'pct' | 'sum'; value: number }

/** Chegirmasiz qator summasi */
export const lineGross = (i: CartItem) => Math.round(i.fixedTotal ?? i.qty * i.price);
/** Qator chegirmasidan keyingi summa */
export const lineTotal = (i: CartItem) => Math.max(0, lineGross(i) - Math.round(i.discount ?? 0));

/** Chek chegirmasi summasi (qator chegirmalaridan keyingi summadan) */
export function cartDiscountAmount(subtotal: number, d: CartDiscount | null): number {
  if (!d || d.value <= 0) return 0;
  const v = d.kind === 'pct' ? Math.round((subtotal * Math.min(d.value, 100)) / 100) : Math.round(d.value);
  return Math.min(Math.max(0, v), subtotal);
}

/**
 * Serverga: har qatorning chegirmasi so'mda = qator chegirmasi + chek chegirmasining ulushi
 * (qator summasiga mutanosib, yaxlitlash qoldig'i eng katta qatorga).
 */
export function lineDiscounts(items: CartItem[], d: CartDiscount | null): number[] {
  const totals = items.map(lineTotal);
  const sub = totals.reduce((a, b) => a + b, 0);
  const extra = cartDiscountAmount(sub, d);
  const shares = totals.map((t) => (sub > 0 ? Math.floor((extra * t) / sub) : 0));
  let rest = extra - shares.reduce((a, b) => a + b, 0);
  const order = totals.map((t, i) => [t, i] as const).sort((a, b) => b[0] - a[0]);
  for (const [t, i] of order) { if (rest <= 0) break; if (totals[i] - shares[i] > 0 && t > 0) { shares[i] += 1; rest -= 1; } }
  return items.map((it, i) => Math.round(it.discount ?? 0) + shares[i]);
}
