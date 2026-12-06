import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import type { ShiftReport } from '@/lib/shift';
import './shift.css';

/** Joriy foydalanuvchining ochiq smenasi: undefined — yuklanmoqda, null — smena yo'q */
export function useOpenShift(active = true): ShiftReport | null | undefined {
  const [s, setS] = useState<ShiftReport | null | undefined>(undefined);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    api<ShiftReport | null>('/api/shifts/current').then((r) => { if (alive) setS(r); }).catch(() => { if (alive) setS(null); });
    return () => { alive = false; };
  }, [active]);
  return s;
}

/**
 * "Kassadan to'landi" belgisi: pul smenadagi naqddan berilsa — Z-hisobotda kutilgan naqddan ayiriladi.
 * Smena ochiq bo'lmasa — o'chiq (kassaga ta'sir qilmaydi).
 */
export function CashToggle({ shift, checked, onChange, amount, label = "Kassadan (naqd) to'landi" }: {
  shift: ShiftReport | null | undefined;
  checked: boolean;
  onChange: (v: boolean) => void;
  /** Tekshirish uchun: kassada shuncha naqd bormi */
  amount?: number;
  label?: string;
}) {
  const have = shift?.expected_cash ?? 0;
  const short = !!shift && checked && amount !== undefined && amount > have;
  return (
    <label className={`sh-cash${!shift ? ' is-off' : ''}${short ? ' is-short' : ''}`}>
      <input type="checkbox" checked={!!shift && checked} disabled={!shift} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <b>{label}</b>
        <small>
          {shift === undefined ? 'Smena tekshirilmoqda…'
            : !shift ? "Sizda ochiq smena yo'q — kassa hisobiga ta'sir qilmaydi"
            : short ? `Kassada faqat ${money(have)} bor`
            : `Kassada hozir ${money(have)} · smena hisobida ayiriladi`}
        </small>
      </span>
    </label>
  );
}
