import { useEffect, useRef, useState } from 'react';
import { money, parseNum } from '@/lib/format';
import { Button, Field, Modal, Tabs } from '@/components/ui';
import { hasKeyboard } from '@/lib/device';
import type { CartDiscount } from './types';

interface Props {
  open: boolean;
  title: string;
  /** Chegirma qo'llanadigan summa */
  base: number;
  initial: CartDiscount | null;
  /** Kassir chegirmasi chegarasi, % (admin uchun — berilmaydi) */
  maxPct?: number | null;
  onApply: (d: CartDiscount | null) => void;
  onClose: () => void;
}

const QUICK = [5, 10, 15, 20];

/** Chegirma: foizda yoki so'mda. Qator uchun ham, butun chek uchun ham. */
export function DiscountModal({ open, title, base, initial, maxPct, onApply, onClose }: Props) {
  const [kind, setKind] = useState<CartDiscount['kind']>('pct');
  const [val, setVal] = useState('');
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setKind(initial?.kind ?? 'pct');
    setVal(initial && initial.value > 0 ? String(initial.value) : '');
    if (hasKeyboard()) setTimeout(() => ref.current?.select(), 50);
  }, [open, initial]);

  const n = parseNum(val);
  const ok = Number.isFinite(n) && n >= 0 && (kind === 'pct' ? n <= 100 : n <= base);
  const amount0 = !ok ? 0 : kind === 'pct' ? Math.round((base * n) / 100) : Math.round(n);
  // Kassir chegarasi: summa ham foizga aylantirib tekshiriladi
  const overLimit = maxPct != null && base > 0 && (amount0 / base) * 100 > maxPct + 0.5;
  const amount = overLimit ? 0 : amount0;
  const error = val !== '' && !ok ? (kind === 'pct' ? "Ko'pi bilan 100%" : `Ko'pi bilan ${money(base)}`)
    : overLimit ? `Kassir ko'pi bilan ${maxPct}% chegirma bera oladi (${money(Math.floor((base * maxPct!) / 100))})` : null;

  const apply = () => {
    if (!ok || overLimit) return;
    onApply(n > 0 ? { kind, value: kind === 'pct' ? Math.round(n * 100) / 100 : Math.round(n) } : null);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={title}
           footer={<>
             {initial && <Button variant="ghost" onClick={() => { onApply(null); onClose(); }}>Olib tashlash</Button>}
             <Button icon="fa-check" disabled={!ok || overLimit} onClick={apply}>Qo'llash</Button>
           </>}>
      <Tabs fill label="Chegirma turi" value={kind} onChange={(k) => { setKind(k); setVal(''); ref.current?.focus(); /* darhol — tez yozilgan raqam yo'qolmasin */ }}
            items={[{ value: 'pct', label: 'Foiz, %' }, { value: 'sum', label: "Summa, so'm" }]} />
      <form className="pos-disc" onSubmit={(e) => { e.preventDefault(); apply(); }}>
        <Field ref={ref} label={kind === 'pct' ? 'Chegirma foizi' : "Chegirma summasi"} money inputMode="decimal"
               value={val} onChange={(e) => setVal(e.target.value.replace(/[^\d.,]/g, '').replace(',', '.'))}
               error={error} placeholder="0" />
        {kind === 'pct' && (
          <div className="co-quick">
            {QUICK.filter((p) => maxPct == null || p <= maxPct).map((p) => <button key={p} type="button" onClick={() => setVal(String(p))}>{p}%</button>)}
          </div>
        )}
        <dl className="pos-disc__sum">
          <div><dt>Summa</dt><dd>{money(base)}</dd></div>
          <div><dt>Chegirma</dt><dd className="is-minus">−{money(amount)}</dd></div>
          <div className="is-total"><dt>To'lanadi</dt><dd>{money(base - amount)}</dd></div>
        </dl>
      </form>
    </Modal>
  );
}
