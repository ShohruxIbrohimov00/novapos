import { useMemo, useState } from 'react';
import { localDate } from '@/lib/format';
import { DatePicker, Select } from '@/components/ui';

/* ═══ Davr tanlash — bitta Select (Bugun / Kecha / 7 kun / Oy / Sana) ═══
   "Oy" tanlansa — ostida qaysi oy (oxirgi 24 oy); "Sana" — dan/gacha.
   Sotuv tarixi, kirimlar va boshqa ro'yxatlarda bir xil ishlaydi. */

export type PeriodKind = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
const thisMonth = () => { const t = new Date(); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}`; };

export const PERIOD_OPTIONS: { value: PeriodKind; label: string }[] = [
  { value: 'today', label: 'Bugun' }, { value: 'yesterday', label: 'Kecha' }, { value: 'week', label: '7 kun' },
  { value: 'month', label: 'Oy' }, { value: 'custom', label: 'Sana' },
];

function monthOptions(): { value: string; label: string }[] {
  const t = new Date();
  return Array.from({ length: 24 }, (_, i) => {
    const d = new Date(t.getFullYear(), t.getMonth() - i, 1);
    return { value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}` };
  });
}

function rangeOf(p: PeriodKind, month: string, from: string, to: string): [string, string] {
  const t = new Date();
  const d = (days: number) => localDate(new Date(t.getFullYear(), t.getMonth(), t.getDate() - days));
  if (p === 'today') return [d(0), d(0)];
  if (p === 'yesterday') return [d(1), d(1)];
  if (p === 'week') return [d(6), d(0)];
  if (p === 'month') {
    const [y, m] = month.split('-').map(Number);
    const last = localDate(new Date(y, m, 0));               // oyning oxirgi kuni
    return [`${month}-01`, last < d(0) ? last : d(0)];        // shu oy — bugungacha
  }
  return [from || d(0), to || from || d(0)];
}

export interface PeriodState {
  period: PeriodKind; setPeriod: (p: PeriodKind) => void;
  month: string; setMonth: (m: string) => void;
  from: string; setFrom: (v: string) => void;
  to: string; setTo: (v: string) => void;
  start: string; end: string;
  /** Bir necha kun — ro'yxatda sana ham ko'rsatiladi */
  multiDay: boolean;
  /** Matnda: "bugun", "noyabr 2026", "01.11 – 19.11" */
  label: string;
}

export function usePeriod(initial: PeriodKind = 'today'): PeriodState {
  const [period, setPeriod] = useState<PeriodKind>(initial);
  const [month, setMonth] = useState(thisMonth);
  const [from, setFrom] = useState(localDate());
  const [to, setTo] = useState(localDate());
  const [start, end] = rangeOf(period, month, from, to);
  const f = (iso: string) => iso.split('-').reverse().slice(0, 2).join('.');
  const label = period === 'today' ? 'bugun' : period === 'yesterday' ? 'kecha' : period === 'week' ? 'oxirgi 7 kun'
    : period === 'month' ? `${MONTHS[Number(month.slice(5)) - 1].toLowerCase()} ${month.slice(0, 4)}`
    : start === end ? f(start) : `${f(start)} – ${f(end)}`;
  return { period, setPeriod, month, setMonth, from, setFrom, to, setTo, start, end, multiDay: start !== end, label };
}

/** Davr tanlovi (ixcham trigger) */
export function PeriodSelect({ p, onChange, className = 'sl-period' }: { p: PeriodState; onChange?: () => void; className?: string }) {
  return (
    <Select<PeriodKind> bare aria-label="Davr" className={className} value={p.period} options={PERIOD_OPTIONS}
                        onChange={(v) => { p.setPeriod(v); onChange?.(); }} />
  );
}

/** "Oy" — oy tanlovi; "Sana" — dan/gacha. Boshqa davrlarda hech narsa chizmaydi */
export function PeriodExtra({ p, onChange }: { p: PeriodState; onChange?: () => void }) {
  const months = useMemo(monthOptions, []);
  if (p.period === 'month') {
    return <Select<string> bare aria-label="Oy" className="sl-month" value={p.month} options={months} searchable={false}
                           onChange={(m) => { p.setMonth(m); onChange?.(); }} />;
  }
  if (p.period === 'custom') {
    return (
      <div className="sl-dates">
        <DatePicker label="Dan" value={p.from} max={p.to || localDate()} onChange={p.setFrom} />
        <DatePicker label="Gacha" value={p.to} min={p.from || undefined} max={localDate()} onChange={p.setTo} />
      </div>
    );
  }
  return null;
}
