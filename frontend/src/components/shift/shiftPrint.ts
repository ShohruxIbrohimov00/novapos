import { paperWidth, toPrinterText } from '@/lib/printer';
import { dateTime, money } from '@/lib/format';
import type { ShiftReport } from '@/lib/shift';
import { storeName } from '@/pages/pos/receipt';
import { diffLabel, shiftSections, visibleRows } from './shiftLines';

/** X/Z-hisobot — termoprinter uchun matn (58mm / 80mm) */
export function shiftReportText(r: ShiftReport): string {
  const W = paperWidth();
  const P = toPrinterText;
  const m = (n: number) => P(money(n, false));
  const center = (t: string) => { t = P(t).slice(0, W); return ' '.repeat(Math.max(0, Math.floor((W - t.length) / 2))) + t; };
  // Yorliq va summa bir qatorga sig'masa — yorliq o'z qatorida (bo'lib), summa keyingi qatorda o'ngda.
  // Hech narsa kesilmaydi: chekdagi har so'z o'qilishi kerak.
  const lr = (l: string, rt: string) => {
    l = P(l); rt = P(rt);
    if (l.length + rt.length + 1 <= W) return l + ' '.repeat(W - l.length - rt.length) + rt;
    const out: string[] = [];
    while (l.length > W) { out.push(l.slice(0, W)); l = l.slice(W); }
    out.push(l, rt.padStart(W));
    return out.join('\n');
  };
  const line = '-'.repeat(W);
  const L: string[] = [
    center(storeName().toUpperCase()),
    center(r.is_open ? 'JORIY SMENA (oraliq)' : 'SMENA YOPILDI'),
    center(`Smena #${r.id}`),
    line,
    lr('Kassir', r.employee_name || '—'),
    lr('Ochildi', dateTime(r.opened_at)),
    lr(r.closed_at ? 'Yopildi' : 'Chop etildi', dateTime(r.closed_at || new Date().toISOString())),
  ];
  for (const sec of shiftSections(r)) {
    L.push(line, P(sec.title.toUpperCase()));
    for (const [label, v, s] of visibleRows(sec.rows)) {
      const row = lr(label, (s && s !== '=' ? `${s === '−' ? '-' : s} ` : '') + m(v));
      if (s === '=') L.push('-'.repeat(Math.min(W, 12)).padStart(W));
      L.push(row);
    }
    if (sec.key === 'cash' && r.counted_cash != null) {
      L.push(lr('Sanalgan', m(r.counted_cash)), lr('Natija', diffLabel(r.difference ?? 0, (n) => money(n, false))));
    }
  }
  const moves = [
    ...r.movements.map((x) => [x.created_at, x.reason || (x.kind === 'in' ? 'Kiritildi' : 'Olindi'), (x.kind === 'in' ? '+' : '-') + m(x.amount)] as const),
    ...(r.outflows ?? []).map((o) => [o.created_at, (o.kind === 'expense' ? 'Chiqim: ' : '') + o.reason, '-' + m(o.amount)] as const),
  ].sort((x, y) => String(x[0] ?? '').localeCompare(String(y[0] ?? '')));
  if (moves.length) {
    L.push(line, 'KIRIM-CHIQIM');
    for (const [t, reason, amt] of moves) L.push(lr(`${t ? dateTime(t).slice(11) : ''} ${reason}`, amt));
  }
  if (r.notes) L.push(line, P(`Izoh: ${r.notes}`));
  if (!r.is_open) L.push(line, '', lr('Kassir imzosi:', '__________'));
  L.push('', '');
  return L.join('\n');
}
