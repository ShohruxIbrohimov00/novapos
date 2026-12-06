import type { Unit } from '@/lib/products';
import { localDate } from '@/lib/format';
import { getUser, isAdmin } from '@/lib/auth';

export type Method = 'naqd' | 'plastik' | 'nasiya' | 'aralash';

export interface SaleItem {
  id: number;
  product_id: number;
  product_name: string;
  barcode: string | null;
  quantity: number;            // qaytarilganlardan keyin qolgani
  sold_quantity: number;
  returned_quantity: number;
  unit_price: number;
  /** Qolgan miqdor × narx */
  subtotal?: number;
  /** Qator chegirmasi (sotilgan miqdor uchun) */
  discount_amount?: number;
  final_amount: number;        // qolgan miqdor uchun (chegirma va yaxlitlash ulushi bilan)
  unit_type: Unit;
}

export interface Sale {
  id: number;
  receipt_number: string;
  /** Ko'rsatiladigan raqam (1, 2, 3...) */
  receipt_label?: string;
  total_amount: number;
  /** Qaytarishlardan keyingi summa */
  net_amount: number;
  /** Nasiya: shu chek bo'yicha qolgan qarz */
  debt_left: number;
  paid_amount: number;
  /** Karta orqali qismi (plastik/aralash) */
  card_amount?: number;
  change_amount: number;
  payment_method: Method;
  customer_id: number | null;
  customer_name: string | null;
  employee_name: string | null;
  notes: string | null;
  is_cancelled: boolean;
  cancelled_by_name: string | null;
  cancelled_at?: string | null;
  refunded_amount: number;
  returns_count: number;
  fully_returned: boolean;
  created_at: string;
  items: SaleItem[];
  /** Yaxlitlash, so'm (85 500 → 85 000: −500) — qatorlarga taqsimlangan */
  rounding_amount?: number;
}

export interface SaleReturn {
  id: number;
  sale_id?: number;
  receipt_number?: string;
  receipt_label?: string;
  product_id: number;
  product_name: string;
  quantity: number;
  refund_amount: number;
  cash_amount?: number;
  debt_amount?: number;
  refund_method?: 'naqd' | 'plastik';
  is_cancel?: boolean;
  reason: string | null;
  employee_name: string;
  created_at: string;
}

export interface Summary {
  count: number;
  /** Cheklar jami (qaytarishdan oldin) */
  gross: number;
  /** Sof savdo = cheklar − qaytarishlar (qaytarish o'z sanasi bilan) */
  total: number;
  /** Aralash to'lov naqd/plastik ga bo'lingan */
  by_method: Record<'naqd' | 'plastik' | 'nasiya', number>;
  returns_count: number;
  returns_amount: number;
  cancelled_count: number;
}

export const METHOD: Record<Method, { label: string; icon: string; tone: 'green' | 'blue' | 'amber' }> = {
  naqd: { label: 'Naqd', icon: 'fa-money-bill-wave', tone: 'green' },
  plastik: { label: 'Plastik', icon: 'fa-credit-card', tone: 'blue' },
  nasiya: { label: 'Nasiya', icon: 'fa-hand-holding-dollar', tone: 'amber' },
  aralash: { label: 'Naqd + karta', icon: 'fa-wallet', tone: 'blue' },
};

/** Kassir faqat bugungi chekdan qaytara oladi (backend ham shunday tekshiradi) */
export function canReturn(s: Sale): boolean {
  if (s.is_cancelled || !s.items.length) return false;
  return isAdmin(getUser()) || localDate(new Date(s.created_at)) === localDate();
}

/** Chek raqami ko'rinishi: "CH-AB12CD34" → "AB12CD34" */
export const shortReceipt = (r: string) => r.replace(/^CH-/, '').replace(/^\d+-(\d+)$/, '$1');
/** Chekda ko'rsatiladigan raqam: do'kon ichidagi tartib raqami (1, 2, 3...), eski cheklarda — eski kod */
export const receiptNo = (s: { receipt_label?: string | null; receipt_number?: string | null }) =>
  s.receipt_label || shortReceipt(s.receipt_number ?? '');
