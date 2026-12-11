import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { Button, Field, Modal, useToast } from '@/components/ui';
import { applyKey, Numpad } from './Numpad';
import { hasKeyboard } from '@/lib/device';
import { useBreakpoint } from '@/lib/useBreakpoint';

export type PayMethod = 'naqd' | 'plastik' | 'nasiya' | 'aralash';
import { matchCustomer, type Customer } from '@/pages/customers/types';
type Cust = Pick<Customer, 'id' | 'full_name' | 'phone' | 'current_debt' | 'page_number'> & { is_active?: boolean };

export interface CheckoutResult {
  method: PayMethod;
  /** Mijoz bergan naqd (plastikda — jami) */
  paid: number;
  /** Aralash: karta qismi */
  card?: number;
  /** Yaxlitlash, so'm: −500 (85 500 → 85 000) yoki +500 (→ 86 000) */
  rounding: number;
  customer: { id: number; name: string } | null;
}

interface Props {
  open: boolean;
  total: number;
  busy: boolean;
  onClose: () => void;
  onSubmit: (r: CheckoutResult) => void;
}

const METHODS: { value: PayMethod; label: string; icon: string }[] = [
  { value: 'naqd', label: 'Naqd', icon: 'fa-money-bill-wave' },
  { value: 'plastik', label: 'Karta', icon: 'fa-credit-card' },
  { value: 'aralash', label: 'Naqd+karta', icon: 'fa-money-bill-transfer' },
  { value: 'nasiya', label: 'Nasiya', icon: 'fa-book' },
];

/** 85 500 → [85 000, 86 000]: mayda pul yo'q — kassir pastga yoki yuqoriga yaxlitlaydi */
function roundOptions(total: number): { value: number; delta: number }[] {
  const rest = Math.round(total) % 1000;
  if (!rest) return [];
  const down = Math.round(total) - rest;
  return [{ value: down, delta: -rest }, { value: down + 1000, delta: 1000 - rest }].filter((o) => o.value > 0);
}

export function CheckoutModal({ open, total: cartTotal, busy, onClose, onSubmit }: Props) {
  // Ekranda o'zimizning raqam paneli bor (planshet, yotqizilgan telefon) va sensorli qurilma —
  // telefonning o'z klaviaturasi chiqmaydi (aks holda ikkalasi birdan chiqib, oynani yopadi)
  const padOnly = useBreakpoint() !== 'phone' && !hasKeyboard();
  const toast = useToast();
  const [method, setMethod] = useState<PayMethod>('naqd');
  // Yaxlitlash — to'lanadigan summa shundan keyin (hamma hisob "total" bo'yicha)
  const [rounding, setRounding] = useState(0);
  const total = Math.round(cartTotal) + rounding;
  const [paid, setPaid] = useState('');
  const [card, setCard] = useState('');
  const [padTarget, setPadTarget] = useState<'paid' | 'card'>('paid');
  const cardRef = useRef<HTMLInputElement>(null);
  const [customers, setCustomers] = useState<Cust[] | null>(null);
  const [q, setQ] = useState('');
  const [customer, setCustomer] = useState<{ id: number; name: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const paidRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setMethod('naqd'); setRounding(0); setPaid(String(Math.round(cartTotal))); setCard(''); setPadTarget('paid'); setCustomer(null); setQ(''); setAdding(false); setError(null);
    // Kompyuter: summa belgilanadi (darhol boshqa summa yozish mumkin). Telefon: klaviatura chiqmaydi —
    // summa allaqachon yozilgan, "Sotuvni yakunlash" ni bosish kifoya
    if (hasKeyboard()) setTimeout(() => paidRef.current?.select(), 50);
  }, [open, cartTotal]);

  // Nasiya tanlanganda mijozlar ro'yxati (oflayn bo'lsa — keshdan)
  useEffect(() => {
    if (!open || method !== 'nasiya' || customers) return;
    api<Cust[]>('/api/customers/').then((l) => setCustomers(l.filter((c) => c.is_active !== false))).catch(() => setCustomers([]));
  }, [open, method, customers]);

  // Bet raqami ("42"), ism yoki telefon. Aynan shu bet — birinchi
  const found = useMemo(() => {
    const t = q.trim();
    if (!t || !customers) return [];
    const list = customers.filter((c) => matchCustomer(c as Customer, t));
    if (/^\d+$/.test(t)) list.sort((a, b) => (a.page_number === Number(t) ? -1 : 0) - (b.page_number === Number(t) ? -1 : 0));
    return list.slice(0, 6);
  }, [q, customers]);

  const paidNum = Math.round(parseFloat(paid) || 0);
  const cardNum = Math.round(parseFloat(card) || 0);
  const cashDue = method === 'aralash' ? Math.round(total) - cardNum : Math.round(total);

  // Yaxlitlash tanlansa — "mijoz bergan pul" ham yangi summaga (naqdda)
  const chooseRounding = (delta: number) => {
    const next = rounding === delta ? 0 : delta;
    setRounding(next); setError(null);
    if (method === 'naqd') setPaid(String(Math.round(cartTotal) + next));
  };

  const chooseMethod = (m: PayMethod) => {
    setMethod(m); setError(null);
    if (m === 'plastik') setRounding(0);            // karta aniq summani yechadi
    if (m === 'aralash') {
      // Odatda: karta summasi kiritiladi, qolgani naqd
      setCard(''); setPaid(''); setPadTarget('card');
      if (hasKeyboard()) setTimeout(() => cardRef.current?.focus(), 30);
    } else {
      setPaid(m === 'nasiya' ? '' : String(Math.round(m === 'plastik' ? cartTotal : total))); setPadTarget('paid');
    }
  };
  const onCard = (v: string) => {
    setCard(v);
    const c = Math.round(parseFloat(v) || 0);
    setPaid(c > 0 && c < total ? String(Math.round(total) - c) : '');      // naqd — qolgan summa
  };

  const submit = () => {
    if (busy) return;
    if (method === 'nasiya' && !customer) { setError('Qarzga yozish uchun mijozni tanlang'); return; }
    if (method === 'naqd' && paidNum < Math.round(total)) { setError(`Yetmaydi: yana ${money(Math.round(total) - paidNum)} kerak`); return; }
    if (method === 'nasiya' && paidNum > total) { setError("To'lagan pul jamidan ko'p bo'lmasin"); return; }
    if (method === 'aralash') {
      if (cardNum <= 0) { setError('Karta orqali summani kiriting'); return; }
      if (cardNum >= Math.round(total)) { setError("Karta summasi jamidan kam bo'lsin — hammasi kartadan bo'lsa, «Plastik» tanlang"); return; }
      if (paidNum < cashDue) { setError(`Naqd yetmaydi: yana ${money(cashDue - paidNum)} kerak`); return; }
    }
    setError(null);
    onSubmit({ method, paid: method === 'plastik' ? Math.round(total) : paidNum, card: method === 'aralash' ? cardNum : undefined, rounding, customer });
  };

  const addCustomer = async () => {
    if (!newName.trim()) { toast.show('Mijoz ismini kiriting', 'error'); return; }
    try {
      const c = await api<Cust>('/api/customers/', 'POST', { full_name: newName.trim(), phone: newPhone.trim() || null });
      setCustomers((l) => [c, ...(l ?? [])]);
      setCustomer({ id: c.id, name: c.full_name });
      setAdding(false); setNewName(''); setNewPhone(''); setError(null);
      toast.show("Mijoz qo'shildi", 'success');
    } catch (e) { toast.show((e as Error).message, 'error'); }
  };

  return (
    <Modal open={open} onClose={onClose} title="To'lov" wide persistent={busy} className="co-sheet"
      footer={<>
        <Button variant="ghost" onClick={onClose} disabled={busy}>Orqaga</Button>
        <Button variant="primary" size="lg" icon="fa-check" loading={busy} onClick={submit}>
          {method === 'nasiya' ? 'Qarzga yozish' : 'Sotuvni yakunlash'}
        </Button>
      </>}>
      <div className="co-total">
        <span>Jami</span>
        <b>{money(total)}</b>
      </div>
      {method !== 'plastik' && roundOptions(cartTotal).length > 0 && (
        <div className="co-round" role="group" aria-label="Yaxlitlash">
          <span>Yaxlitlash</span>
          {roundOptions(cartTotal).map((o) => (
            <button key={o.delta} type="button" aria-pressed={rounding === o.delta} onClick={() => chooseRounding(o.delta)}>
              {money(o.value, false)} <small>{o.delta > 0 ? '+' : '−'}{money(Math.abs(o.delta), false)}</small>
            </button>
          ))}
        </div>
      )}

      <div className="co-methods" role="group" aria-label="To'lov turi">
        {METHODS.map((m) => (
          <button key={m.value} type="button" aria-pressed={method === m.value} onClick={() => chooseMethod(m.value)}>
            <i className={`fa-solid ${m.icon}`} aria-hidden="true" />
            <span>{m.label}</span>
          </button>
        ))}
      </div>

      {method === 'nasiya' && (
        <section className="co-cust" aria-label="Mijoz">
          {customer ? (
            <div className="co-cust__chosen">
              <i className="fa-solid fa-user" aria-hidden="true" />
              <b>{customer.name}</b>
              <Button variant="ghost" size="sm" onClick={() => { setCustomer(null); setQ(''); }}>O'zgartirish</Button>
            </div>
          ) : adding ? (
            <div className="co-cust__new">
              <Field label="Yangi mijoz ismi" required value={newName} onChange={(e) => setNewName(e.target.value)}
                     onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addCustomer(); } }} />
              <Field label="Telefon" type="tel" inputMode="tel" value={newPhone} onChange={(e) => setNewPhone(e.target.value)}
                     onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addCustomer(); } }} />
              <div className="co-cust__row">
                <Button variant="ghost" onClick={() => setAdding(false)}>Bekor qilish</Button>
                <Button onClick={addCustomer} icon="fa-user-plus">Mijozni qo'shish</Button>
              </div>
            </div>
          ) : (
            <>
              <div className="co-cust__row">
                <Field icon="fa-magnifying-glass" placeholder="Daftar beti, ism yoki telefon" aria-label="Mijoz qidirish"
                       value={q} onChange={(e) => setQ(e.target.value)} autoFocus={hasKeyboard()}
                       onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); e.stopPropagation(); setCustomer({ id: found[0].id, name: found[0].full_name }); } }} />
                <Button variant="outline" icon="fa-user-plus" onClick={() => { setAdding(true); setNewName(q); }}>Yangi</Button>
              </div>
              {found.length > 0 && (
                <ul className="co-cust__list">
                  {found.map((c) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => setCustomer({ id: c.id, name: c.full_name })}>
                        <span className="cust-pagebadge" aria-label={`${c.page_number ?? '—'}-bet`}>{c.page_number ?? '—'}</span>
                        <b>{c.full_name}</b>
                        <small>{c.phone || '—'}</small>
                        {c.current_debt > 0 && <span className="ui-badge ui-badge--red">qarz {money(c.current_debt, false)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {q && customers && !found.length && <p className="co-hint">Topilmadi — "Yangi" tugmasi bilan qo'shing</p>}
            </>
          )}
        </section>
      )}

      {method !== 'plastik' && (
        <div className="co-pay">
          <div className="co-pay__input">
            {method === 'aralash' && (
              <Field ref={cardRef} label="Karta orqali" money inputMode={padOnly ? 'none' : 'numeric'} icon="fa-credit-card"
                     value={card} onChange={(e) => onCard(e.target.value.replace(/\D/g, ''))} onFocus={() => setPadTarget('card')}
                     hint={cardNum > 0 && cardNum < total ? `Naqd qismi: ${money(cashDue)}` : undefined}
                     onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); paidRef.current?.focus(); paidRef.current?.select(); } }} />
            )}
            <Field ref={paidRef} label={method === 'nasiya' ? "Hozir to'ladi (ixtiyoriy)" : method === 'aralash' ? 'Naqd berdi' : 'Mijoz bergan pul'} money inputMode={padOnly ? 'none' : 'numeric'}
                   icon={method === 'aralash' ? 'fa-money-bill-wave' : undefined}
                   value={paid} placeholder="0" onChange={(e) => setPaid(e.target.value.replace(/\D/g, ''))}
                   onFocus={(e) => { setPadTarget('paid'); e.target.select(); }}
                   onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} />
          </div>
          <div className="co-pay__pad">
            <Numpad decimal={false} onKey={(k) => (method === 'aralash' && padTarget === 'card'
              ? onCard(applyKey(card, k, 0)) : setPaid((b) => applyKey(b, k, 0)))} />
          </div>
        </div>
      )}

      {error && <p className="co-error" role="alert">{error}</p>}
    </Modal>
  );
}
