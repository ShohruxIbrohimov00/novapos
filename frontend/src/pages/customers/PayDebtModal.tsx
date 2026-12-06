import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { hasKeyboard } from '@/lib/device';
import { money } from '@/lib/format';
import { Button, Field, Modal, useToast } from '@/components/ui';
import type { Customer } from './types';

type Method = 'naqd' | 'plastik';

/** Qarz to'lovi: summa (sukut — butun qarz), to'lov turi. Ro'yxatdan ham, tarixdan ham ochiladi. */
export function PayDebtModal({ customer, onClose, onPaid }: { customer: Customer | null; onClose: () => void; onPaid: (c: Customer) => void }) {
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Method>('naqd');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const debt = Math.round(customer?.current_debt ?? 0);

  useEffect(() => {
    if (!customer) return;
    setAmount(String(debt)); setMethod('naqd'); setErr(null);
    if (hasKeyboard()) setTimeout(() => ref.current?.select(), 50);
  }, [customer?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const v = Math.round(Number(amount.replace(/\s/g, '')) || 0);
  const pay = async () => {
    if (!customer || busy) return;
    if (v <= 0) { setErr("To'lov summasini kiriting"); return; }
    if (v > debt) { setErr(`Qarzdan ko'p: qarz ${money(debt)}`); return; }
    setBusy(true); setErr(null);
    try {
      const c = await api<Customer>('/api/customers/payment', 'POST', { customer_id: customer.id, amount: v, payment_method: method });
      toast.show(`${customer.full_name}: ${money(v)} qabul qilindi`, 'success');
      onPaid(c); onClose();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={!!customer} onClose={onClose} persistent={busy}
           title={customer ? `${customer.page_number ? `${customer.page_number}-bet · ` : ''}${customer.full_name}` : ''}
           footer={<>
             <Button variant="ghost" onClick={onClose} disabled={busy}>Bekor</Button>
             <Button icon="fa-hand-holding-dollar" loading={busy} onClick={pay}>Qabul qilish</Button>
           </>}>
      <form className="cu-pay" onSubmit={(e) => { e.preventDefault(); pay(); }} noValidate>
        <div className="cu-pay__debt"><span>Qarz</span><b>{money(debt)}</b></div>
        <Field ref={ref} label="To'lov summasi" money inputMode="numeric" value={amount.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}
               onChange={(e) => { setAmount(e.target.value.replace(/\D/g, '')); setErr(null); }} error={err}
               hint={v > 0 && v < debt ? `Qoladi: ${money(debt - v)}` : v === debt && debt > 0 ? "Qarz to'liq yopiladi" : undefined} />
        <div className="cu-methods" role="group" aria-label="To'lov turi">
          {([['naqd', 'Naqd', 'fa-money-bill-wave'], ['plastik', 'Karta', 'fa-credit-card']] as const).map(([k, l, i]) => (
            <button key={k} type="button" aria-pressed={method === k} onClick={() => setMethod(k)}>
              <i className={`fa-solid ${i}`} aria-hidden="true" /> {l}
            </button>
          ))}
        </div>
      </form>
    </Modal>
  );
}
