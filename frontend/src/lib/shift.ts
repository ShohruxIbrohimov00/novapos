// Kassa smenasi — server: /api/shifts (app/api/shifts.py, hisob — app/cashbook.py)
export interface CashMovement {
  id: number;
  kind: 'in' | 'out';
  amount: number;
  reason: string | null;
  employee_name: string | null;
  created_at: string;
}

export interface ShiftReport {
  id: number;
  employee_id: number | null;
  employee_name: string | null;
  opened_at: string;
  closed_at: string | null;
  is_open: boolean;
  is_auto: boolean;
  opening_cash: number;
  cash_added: number;
  cash_removed: number;
  /** Kassadan to'langan chiqimlar */
  expenses_cash: number;
  /** Ta'minotchiga kassadan naqd */
  supplier_cash: number;
  outflows: { kind: 'expense' | 'supplier'; amount: number; reason: string; created_at: string | null }[];
  /** Kassada bo'lishi kerak bo'lgan naqd */
  expected_cash: number;
  counted_cash: number | null;
  /** sanalgan − kutilgan (minus — kamomad) */
  difference: number | null;
  notes: string | null;
  movements: CashMovement[];
  sales_count: number;
  cancelled_count: number;
  gross_sales: number;
  by_method: { naqd: number; plastik: number; nasiya: number };
  nasiya_upfront: number;
  returns: number;
  returns_count: number;
  returns_cash: { naqd: number; plastik: number };
  returns_debt: number;
  net_sales: number;
  profit: number;
  debt_payments: { naqd: number; plastik: number };
  cash_in: number;
  card_in: number;
  debt_given: number;
}

export type ShiftListItem = Pick<ShiftReport,
  'id' | 'employee_name' | 'opened_at' | 'closed_at' | 'is_open' | 'is_auto' | 'opening_cash'
  | 'expected_cash' | 'counted_cash' | 'difference' | 'net_sales' | 'sales_count' | 'cash_in' | 'card_in'>;
