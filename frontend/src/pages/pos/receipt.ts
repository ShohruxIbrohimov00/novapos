import { getUser } from '@/lib/auth';
import { paperWidth, toPrinterText } from '@/lib/printer';
import { dateTime, money, qty as fmtQty } from '@/lib/format';
import { isWeight, lineGross, UNIT_SHORT, type CartItem } from './types';

// ── Printer: lib/printer.ts (RawBT, Bluetooth, QZ Tray, brauzer, ulashish) ──
export { printText } from '@/lib/printer';

export interface ReceiptData {
  number: string;
  date: string;          // ISO
  items: CartItem[];
  total: number;
  /** Mijoz bergan NAQD (aralashda — naqd qismi; plastikda — jami) */
  paid: number;
  method: 'naqd' | 'plastik' | 'nasiya' | 'aralash';
  /** Aralash to'lov: karta qismi */
  card?: number;
  /** Chek chegirmasi, so'mda (qator chegirmalari qatorlarning o'zida) */
  discount?: number;
  /** Yaxlitlash, so'm (−500 / +500) — jami shundan keyin */
  rounding?: number;
  customer?: string | null;
  offline?: boolean;
  /** Qayta chiqarilgan chek */
  copy?: boolean;
}

export function storeName(): string {
  try { return localStorage.getItem('receipt_store_name') || getUser()?.store_name || 'NovaPOS'; } catch { return 'NovaPOS'; }
}
export function receiptFooter(): string {
  try { return localStorage.getItem('receipt_footer') || 'Rahmat! Qaytib keling!'; } catch { return 'Rahmat! Qaytib keling!'; }
}

const METHOD = { naqd: 'Naqd', plastik: 'Plastik karta', nasiya: 'Nasiya (qarz)', aralash: 'Naqd + karta' } as const;

/** Qaytim: naqdda — berilgan − jami; aralashda — berilgan naqd − (jami − karta) */
export function receiptChange(r: ReceiptData): number {
  if (r.method === 'naqd') return Math.max(0, r.paid - r.total);
  if (r.method === 'aralash') return Math.max(0, r.paid - (r.total - (r.card ?? 0)));
  return 0;
}

/** Termoprinter uchun matnli chek (58mm / 80mm) */
export function receiptText(r: ReceiptData): string {
  const W = paperWidth();
  // Hamma matn avval printer ko'rinishiga (kirill → lotin, o' → o'), keyin tekislanadi — aks holda qatorlar siljiydi
  const P = toPrinterText;
  const m = (n: number) => P(money(n, false));
  const center = (t: string) => { t = P(t).slice(0, W); return ' '.repeat(Math.max(0, Math.floor((W - t.length) / 2))) + t; };
  const lr = (l: string, rt: string) => {
    l = P(l); rt = P(rt);
    const sp = W - l.length - rt.length;
    return sp >= 1 ? l + ' '.repeat(sp) + rt : l.slice(0, Math.max(0, W - rt.length - 1)) + ' ' + rt;
  };
  const wrap = (t: string) => { t = P(t); const out: string[] = []; while (t.length > W) { out.push(t.slice(0, W)); t = t.slice(W); } out.push(t); return out; };
  const line = '-'.repeat(W);
  const L: string[] = [];
  wrap(storeName().toUpperCase()).forEach((x) => L.push(center(x)));
  L.push(center(dateTime(r.date)), center(`Chek #${r.number}`));
  if (r.offline) L.push(center('(internetsiz)'));
  if (r.copy) L.push(center('(nusxa)'));
  L.push(line);
  for (const i of r.items) {
    wrap(i.name).forEach((x) => L.push(x));
    const q = isWeight(i.unit) ? `${fmtQty(i.qty)} ${UNIT_SHORT[i.unit]}` : fmtQty(i.qty);
    L.push(lr(`  ${q} x ${m(i.price)}`, m(lineGross(i))));
    if (i.discount) L.push(lr('  chegirma', `-${m(i.discount)}`));
  }
  L.push(line);
  // Summa — chegirma va yaxlitlashdan oldingi (tovarlar yig'indisi)
  const before = r.total - (r.rounding ?? 0) + (r.discount ?? 0);
  if (r.discount || r.rounding) L.push(lr('Summa:', m(before)));
  if (r.discount) L.push(lr('Chegirma:', `-${m(r.discount)}`));
  if (r.rounding) L.push(lr('Yaxlitlash:', `${r.rounding > 0 ? '+' : '-'}${m(Math.abs(r.rounding))}`));
  L.push(lr('JAMI:', `${m(r.total)} so'm`), lr("To'lov:", METHOD[r.method]));
  if (r.customer) L.push(lr('Mijoz:', r.customer));
  if (r.method === 'aralash') { L.push(lr('Karta:', m(r.card ?? 0)), lr('Naqd:', m(r.paid))); }
  else if (r.paid > 0) L.push(lr("To'landi:", m(r.paid)));
  if (receiptChange(r) > 0) L.push(lr('Qaytim:', m(receiptChange(r))));
  if (r.method === 'nasiya' && r.total - r.paid > 0) L.push(lr('Qarz:', m(r.total - r.paid)));
  L.push(line);
  wrap(receiptFooter()).forEach((x) => L.push(center(x)));
  L.push('', '');
  return L.join('\n');
}

// ── Ovozlar ──
const sounds: Record<'ok' | 'err', HTMLAudioElement | null> = { ok: null, err: null };
export function beep(kind: 'ok' | 'err') {
  try {
    sounds[kind] ??= new Audio(kind === 'ok' ? '/static/sounds/success.wav' : '/static/sounds/error.wav');
    const a = sounds[kind]!;
    a.currentTime = 0;
    a.play().catch(() => {});
  } catch { /* ovoz yo'q */ }
}
