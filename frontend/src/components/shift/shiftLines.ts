import type { ShiftReport } from '@/lib/shift';

export type Row = [label: string, value: number, sign?: '+' | '−' | '='];
export interface Section { key: 'cash' | 'card' | 'sale'; title: string; icon: string; rows: Row[] }

/** Smena hisobotining bo'limlari — ekran (ShiftReportView) va printer (shiftReportText) bir xil qatorlarni ko'rsatadi */
export function shiftSections(r: ShiftReport): Section[] {
  const card = r.by_method.plastik + r.debt_payments.plastik - r.returns_cash.plastik;
  return [
    { key: 'cash', title: 'Naqd pul', icon: 'fa-money-bill-wave', rows: [
      ["Boshlang'ich", r.opening_cash],
      ['Naqd sotuv', r.by_method.naqd, '+'],
      ["Nasiyada oldindan to'lov", r.nasiya_upfront, '+'],
      ["Qarz to'lovlari", r.debt_payments.naqd, '+'],
      ['Qaytarilgan', r.returns_cash.naqd, '−'],
      ['Kassaga kiritilgan', r.cash_added, '+'],
      ['Kassadan olingan', r.cash_removed, '−'],
      ['Chiqimlar (kassadan)', r.expenses_cash ?? 0, '−'],
      ["Ta'minotchiga to'lov", r.supplier_cash ?? 0, '−'],
      ["Kassada bo'lishi kerak", r.expected_cash, '='],
    ] },
    { key: 'card', title: 'Plastik karta', icon: 'fa-credit-card', rows: [
      ['Karta sotuv', r.by_method.plastik, '+'],
      ["Qarz to'lovlari", r.debt_payments.plastik, '+'],
      ['Kartaga qaytarilgan', r.returns_cash.plastik, '−'],
      ['Jami kartaga', card, '='],
    ] },
    { key: 'sale', title: 'Savdo', icon: 'fa-receipt', rows: [
      [`Cheklar (${r.sales_count} ta${r.cancelled_count ? `, ${r.cancelled_count} bekor` : ''})`, r.gross_sales],
      [`Qaytarish (${r.returns_count} ta)`, r.returns, '−'],
      ['Sof savdo', r.net_sales, '='],
      ['Nasiyaga berildi', r.debt_given],
    ] },
  ];
}

/** Nol qatorlar ko'rsatilmaydi (jami qatorlaridan tashqari) */
export const visibleRows = (rows: Row[]) => rows.filter(([, v, s]) => s === '=' || Math.round(v) !== 0);

/** Farq matni: kamomad / ortiqcha / farq yo'q */
export function diffLabel(diff: number, fmt: (n: number) => string): string {
  return diff === 0 ? "Farq yo'q" : diff < 0 ? `Kamomad ${fmt(-diff)}` : `Ortiqcha ${fmt(diff)}`;
}
