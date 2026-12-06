// Ombor hujjatlari — server: /api/stock (app/api/stock_docs.py)
import type { Unit } from '@/lib/products';

export interface SupplyDocItem {
  product_id: number | null;
  product_name: string;
  unit_type: Unit;
  quantity: number;
  price: number;
  total: number;
  price_out: number | null;
}

export interface SupplyDoc {
  id: number;
  kind: 'in' | 'return';
  supplier_id: number | null;
  supplier_name: string | null;
  doc_number: string | null;
  total_amount: number;
  /** Kirim: shu zahoti to'langan; qaytarish: ta'minotchi naqd qaytargan */
  paid_amount: number;
  /** Kirim: qarzga yozilgan; qaytarish: qarzdan ayirilgan */
  debt_amount: number;
  payment_method: 'naqd' | 'plastik';
  notes: string | null;
  created_by_name: string | null;
  created_at: string;
  items_count: number;
  items?: SupplyDocItem[];
}

export interface InventoryItem {
  product_id: number;
  product_name: string;
  unit_type: Unit;
  expected_qty: number;
  counted_qty: number;
  cost_price: number;
  difference: number;
  counted_at: string | null;
}

export interface InventoryDoc {
  id: number;
  status: 'draft' | 'applied' | 'cancelled';
  notes: string | null;
  created_by_name: string | null;
  created_at: string;
  applied_at: string | null;
  applied_by_name: string | null;
  items_count: number;
  shortage_value: number;
  surplus_value: number;
  shortage_count: number;
  surplus_count: number;
  items?: InventoryItem[];
}

export const INV_STATUS: Record<InventoryDoc['status'], { label: string; tone: 'amber' | 'green' | 'gray' }> = {
  draft: { label: 'Sanalmoqda', tone: 'amber' },
  applied: { label: 'Tasdiqlangan', tone: 'green' },
  cancelled: { label: 'Bekor qilingan', tone: 'gray' },
};
