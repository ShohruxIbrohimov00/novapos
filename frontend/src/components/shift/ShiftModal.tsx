import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { money, parseNum } from '@/lib/format';
import type { ShiftReport } from '@/lib/shift';
import { Button, Field, Modal, useToast } from '@/components/ui';
import { NumField } from '@/pages/products/fields';
import { hasKeyboard } from '@/lib/device';
import { ShiftReportView } from './ShiftReportView';
import { ShiftPrintButton } from './ShiftPrintButton';

type Mode = 'report' | 'in' | 'out' | 'close';
const SHIFT_ACTIONS: { value: Mode; label: string; icon: string }[] = [
  { value: 'report', label: 'Hisobot', icon: 'fa-file-lines' },
  { value: 'in', label: 'Kiritish', icon: 'fa-circle-plus' },
  { value: 'out', label: 'Olish', icon: 'fa-circle-minus' },
  { value: 'close', label: 'Yopish', icon: 'fa-lock' },
];

interface Props {
  open: boolean;
  onClose: () => void;
  /** null — ochiq smena yo'q (ochish formasi ko'rsatiladi) */
  shift: ShiftReport | null;
  /** Smena o'zgardi (ochildi / pul harakati / yopildi → null) */
  onChanged: (s: ShiftReport | null) => void;
}

/** Kassa smenasi: ochish, X-hisobot, pul kiritish/olish, yopish (Z-hisobot) */
export function ShiftModal({ open, onClose, shift, onChanged }: Props) {
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('report');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState<ShiftReport | null>(null);   // yopilgandan keyin Z-hisobot

  useEffect(() => { if (open) { setMode('report'); setAmount(''); setReason(''); setClosed(null); } }, [open]);
  const formRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setAmount(''); setReason('');
    // Amal almashganda — darhol summa maydoniga (kassir sichqonchasiz yozishi uchun)
    if (mode !== 'report' && hasKeyboard()) setTimeout(() => formRef.current?.querySelector<HTMLInputElement>('input')?.focus(), 0);
  }, [mode]);

  const n = parseNum(amount);
  const valid = Number.isFinite(n) && n >= 0 && (mode === 'close' || shift === null || n > 0);

  const submit = async () => {
    if (!valid) { toast.show("Summani to'g'ri yozing", 'error'); return; }
    setBusy(true);
    try {
      if (!shift) {
        const s = await api<ShiftReport>('/api/shifts/open', 'POST', { opening_cash: n });
        toast.show('Smena ochildi', 'success');
        onChanged(s); onClose();
      } else if (mode === 'in' || mode === 'out') {
        const s = await api<ShiftReport>(`/api/shifts/${shift.id}/movement`, 'POST', { kind: mode, amount: n, reason: reason.trim() || null });
        toast.show(mode === 'in' ? `Kassaga ${money(n)} kiritildi` : `Kassadan ${money(n)} olindi`, 'success');
        onChanged(s); setMode('report');
      } else if (mode === 'close') {
        const z = await api<ShiftReport>(`/api/shifts/${shift.id}/close`, 'POST', { counted_cash: n, notes: reason.trim() || null });
        setClosed(z); onChanged(null);
      }
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : 'Saqlanmadi', 'error');
    } finally { setBusy(false); }
  };

  // ── Yopilgan smena: Z-hisobot
  if (closed) {
    return (
      <Modal open={open} onClose={onClose} title="Smena yopildi — yakuniy hisobot" wide
             footer={<><ShiftPrintButton r={closed} /><Button onClick={onClose}>Yopish</Button></>}>
        <ShiftReportView r={closed} />
      </Modal>
    );
  }

  // ── Ochiq smena yo'q: ochish
  if (!shift) {
    return (
      <Modal open={open} onClose={onClose} title="Smenani ochish"
             footer={<>
               <Button variant="ghost" onClick={onClose} disabled={busy}>Keyinroq</Button>
               <Button icon="fa-lock-open" loading={busy} onClick={submit}>Smenani ochish</Button>
             </>}>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <NumField label="Kassadagi naqd pul (boshlang'ich)" isMoney decimals={false} money value={amount} onValue={setAmount}
                    placeholder="0" hint="Smena boshida kassada turgan naqdni sanab yozing" />
        </form>
        <p className="sh-help">Smena yopilganda kassada qancha naqd bo'lishi kerakligi hisoblanadi va sanalgan pul bilan solishtiriladi.</p>
      </Modal>
    );
  }

  const expected = shift.expected_cash;
  const diff = mode === 'close' && Number.isFinite(n) ? Math.round(n - expected) : 0;

  return (
    <Modal open={open} onClose={onClose} title={{ report: 'Joriy smena — kassada qancha pul bor', in: 'Kassaga pul kiritish', out: 'Kassadan pul olish', close: 'Smenani yopish' }[mode]} wide
           footer={mode === 'report' ? <><ShiftPrintButton r={shift} /><Button variant="ghost" onClick={onClose}>Yopish</Button></> : <>
             <Button variant="ghost" onClick={() => setMode('report')} disabled={busy}>Orqaga</Button>
             <Button variant={mode === 'close' ? 'danger' : 'primary'} loading={busy} onClick={submit}
                     icon={mode === 'close' ? 'fa-lock' : mode === 'in' ? 'fa-plus' : 'fa-minus'}>
               {mode === 'close' ? 'Smenani yopish' : mode === 'in' ? 'Kiritish' : 'Olish'}
             </Button>
           </>}>
      <div className="sh-actions" role="group" aria-label="Amal">
        {SHIFT_ACTIONS.map((a) => (
          <button key={a.value} type="button" aria-pressed={mode === a.value} onClick={() => setMode(a.value)}
                  className={a.value === 'close' ? 'is-danger' : undefined}>
            <i className={`fa-solid ${a.icon}`} aria-hidden="true" />
            <span>{a.label}</span>
          </button>
        ))}
      </div>
      <div className="sh-body" ref={formRef}>
        {mode === 'report' && <ShiftReportView r={shift} />}

        {(mode === 'in' || mode === 'out') && (
          <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="sh-form">
            <NumField label={mode === 'in' ? 'Kiritiladigan summa' : 'Olinadigan summa'} isMoney decimals={false} money required
                      value={amount} onValue={setAmount} placeholder="0" />
            <Field label="Izoh" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255}
                   placeholder={mode === 'in' ? 'Masalan: mayda pul' : 'Masalan: inkassatsiya, egasiga berildi'} />
            <p className="sh-help">Hozir kassada bo'lishi kerak: <b>{money(expected)}</b></p>
          </form>
        )}

        {mode === 'close' && (
          <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="sh-form">
            <p className="sh-help">Kassada bo'lishi kerak: <b>{money(expected)}</b>. Naqd pulni sanab, haqiqiy summani yozing.</p>
            <NumField label="Sanalgan naqd pul" isMoney decimals={false} money required value={amount} onValue={setAmount} placeholder="0" />
            {amount !== '' && Number.isFinite(n) && (
              <div className={`sh-diff ${diff < 0 ? 'is-short' : diff > 0 ? 'is-over' : 'is-ok'}`} role="status" aria-live="polite">
                <span>Farq</span>
                <b>{diff === 0 ? "Farq yo'q" : diff < 0 ? `Kamomad ${money(-diff)}` : `Ortiqcha ${money(diff)}`}</b>
              </div>
            )}
            <Field label="Izoh" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000}
                   placeholder="Farq sababi (ixtiyoriy)" />
          </form>
        )}
      </div>
    </Modal>
  );
}
