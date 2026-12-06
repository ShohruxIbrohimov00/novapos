import { describe, expect, it } from 'vitest';
import { shiftReportText } from '@/components/shift/shiftPrint';
import type { ShiftReport } from '@/lib/shift';

const base: ShiftReport = {
  id: 7, employee_id: 1, employee_name: "Ma'mura Qo'chqorova", opened_at: '2026-11-22T08:00:00', closed_at: '2026-11-22T20:00:00',
  is_open: false, is_auto: false, opening_cash: 100000, cash_added: 10000, cash_removed: 50000, expenses_cash: 15000,
  supplier_cash: 0, outflows: [{ kind: 'expense', amount: 15000, reason: 'Ijara — oktabr oyi uchun uzun izoh matni', created_at: '2026-11-22T12:30:00' }],
  expected_cash: 1265000, counted_cash: 1264000, difference: -1000, notes: null,
  movements: [{ id: 1, kind: 'out', amount: 50000, reason: 'Inkassatsiya', employee_name: 'Admin', created_at: '2026-11-22T15:00:00' }],
  sales_count: 42, cancelled_count: 1, gross_sales: 1500000, by_method: { naqd: 1220000, plastik: 280000, nasiya: 0 },
  nasiya_upfront: 0, returns: 0, returns_count: 0, returns_cash: { naqd: 0, plastik: 0 }, returns_debt: 0,
  net_sales: 1500000, profit: 300000, debt_payments: { naqd: 0, plastik: 0 }, cash_in: 1220000, card_in: 280000, debt_given: 0,
};

describe('Z-hisobot chek matni', () => {
  it('58mm: hech bir qator 32 belgidan oshmaydi, summalar o\'ng chetda', () => {
    const lines = shiftReportText(base).split('\n');
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(32);
    const exp = lines.find((l) => l.startsWith("Kassada bo'lishi kerak"))!;
    expect(exp.endsWith('1 265 000')).toBe(true);
    expect(exp.length).toBe(32);
  });

  it('Z: kamomad, kassir imzosi; nol qatorlar yo\'q', () => {
    const t = shiftReportText(base);
    expect(t).toContain('SMENA YOPILDI');
    expect(t).toContain('Kamomad 1 000');
    expect(t).toContain('imzosi');
    expect(t).toContain('Inkassatsiya');
    expect(t).not.toContain("Nasiyada oldindan to'lov");
    // Uzun yorliq kesilmaydi, kirim-chiqim vaqt bo'yicha
    expect(t).toContain('Cheklar (42 ta, 1 bekor)');
    expect(t).toContain('oktabr');
    expect(t.indexOf('Ijara')).toBeLessThan(t.indexOf('Inkassatsiya'));
  });

  it('X (ochiq smena): sanalgan va imzo yo\'q', () => {
    const t = shiftReportText({ ...base, is_open: true, closed_at: null, counted_cash: null, difference: null });
    expect(t).toContain('JORIY SMENA');
    expect(t).not.toContain('Sanalgan');
    expect(t).not.toContain('imzosi');
  });
});
