export interface Customer {
  id: number;
  full_name: string;
  /** Nasiya daftaridagi bet raqami */
  page_number: number | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  current_debt: number;
  total_debt_given: number;
  total_debt_paid: number;
  is_active: boolean;
  created_at: string | null;
  last_purchase_date: string | null;
}

export type HistoryRow =
  | { type: 'sale'; date: string; amount: number; paid: number; debt: number; receipt: string; method: string;
      items: { name: string; qty: number; price: number }[] }
  | { type: 'payment'; date: string; amount: number; method: string; note: string | null };

export const hasDebt = (c: Customer) => (c.current_debt ?? 0) > 0.01;

const norm = (s: string) => s.toLocaleLowerCase('uz').replace(/[ʻʼ’‘`´]/g, "'");

/** Qidiruv: raqam — bet raqami yoki telefon; matn — ism yoki telefon */
export function matchCustomer(c: Customer, term: string): boolean {
  const t = term.trim();
  if (!t) return true;
  const digits = t.replace(/[\s+()-]/g, '');
  if (/^\d+$/.test(digits)) {
    if (/^\d+$/.test(t) && c.page_number === Number(t)) return true;
    return (c.phone ?? '').replace(/\D/g, '').includes(digits);
  }
  return norm(c.full_name).includes(norm(t)) || (c.phone ?? '').includes(t);
}

/** Qarz daftari (GET /api/customers/{id}/ledger) */
export type LedgerRow =
  | { type: 'debt'; date: string; balance: number; sale_id: number; receipt: string; amount: number; upfront: number; debt: number;
      cancelled: boolean; employee: string | null; items: { name: string; qty: number; price: number }[] }
  | { type: 'payment'; date: string; balance: number; amount: number; method: string; note: string | null; employee: string | null }
  | { type: 'return'; date: string; balance: number; sale_id: number; receipt: string | null; product: string; quantity: number;
      amount: number; cancel: boolean; employee: string | null };

export interface Ledger {
  customer: Customer;
  start: string; end: string;
  opening: number; closing: number;
  taken: number; paid: number; returned: number;
  rows: LedgerRow[];
}
