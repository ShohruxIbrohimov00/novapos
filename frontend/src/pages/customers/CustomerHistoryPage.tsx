import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { isAdmin } from '@/lib/auth';
import { dateTime, money, PAYMENT_LABEL, qty } from '@/lib/format';
import { useAsync } from '@/lib/useAsync';
import { Button, EmptyState, Page, Skeleton, useConfirm, useToast } from '@/components/ui';
import { PeriodExtra, PeriodSelect, usePeriod } from '@/components/PeriodSelect';
import { CustomerFormModal } from './CustomerFormModal';
import { PayDebtModal } from './PayDebtModal';
import { hasDebt, type Ledger, type LedgerRow } from './types';
import '@/styles/listpage.css';
import './customers.css';

/**
 * Mijozning qarz daftari. Sukut — shu oy; "Oy" bilan istalgan oy (oxirgi 24 oy), "Sana" — erkin oraliq.
 * Hech narsa o'chirilmaydi — eski oylar har doim ko'rinadi, faqat tanlangan davr yuklanadi (tez).
 */
export function CustomerHistoryPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const per = usePeriod('month');
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [openRow, setOpenRow] = useState<number | null>(null);
  const ledger = useAsync(() => api<Ledger>(`/api/customers/${id}/ledger?start_date=${per.start}&end_date=${per.end}`), [id, per.start, per.end]);
  const L = ledger.data;
  const c = L?.customer;

  const remove = async () => {
    if (!c) return;
    const ok = await confirm({
      title: "Mijozni o'chirish", danger: true, confirmText: "O'chirish", cancelText: 'Orqaga',
      message: `${c.full_name} ro'yxatdan o'chiriladi${c.page_number ? `, ${c.page_number}-bet bo'shaydi` : ''}. Xaridlar tarixi saqlanib qoladi.`,
    });
    if (!ok) return;
    try { await api(`/api/customers/${c.id}`, 'DELETE'); toast.show("Mijoz o'chirildi", 'success'); nav('/customers', { replace: true }); }
    catch (e) { toast.show((e as Error).message, 'error'); }
  };

  const toolbar = (
    <div className="sl-bar">
      <div className="sl-bar__row cu-head">
        <button type="button" className="lp-back" onClick={() => nav('/customers')} aria-label="Mijozlar ro'yxatiga qaytish">
          <i className="fa-solid fa-arrow-left" aria-hidden="true" />
        </button>
        {c ? (
          <>
            <span className="cu-page cu-page--lg" aria-label={`${c.page_number ?? '—'}-bet`}>{c.page_number ?? '—'}</span>
            <div className="cu-head__main">
              <h1>{c.full_name}</h1>
              <span className={hasDebt(c) ? 'tone-danger' : 'tone-success'}>{hasDebt(c) ? `Qarz ${money(c.current_debt)}` : "Qarzi yo'q"}</span>
            </div>
            {c.phone && (
              <a className="lp-icon cu-hide-xs" href={`tel:${c.phone.replace(/\s/g, '')}`} aria-label={`Qo'ng'iroq: ${c.phone}`} title={c.phone}>
                <i className="fa-solid fa-phone" aria-hidden="true" />
              </a>
            )}
            <button type="button" className="lp-icon" onClick={() => setEditing(true)} aria-label="Tahrirlash" title="Tahrirlash">
              <i className="fa-solid fa-pen" aria-hidden="true" />
            </button>
            {hasDebt(c) && (
              <button type="button" className="lp-icon lp-icon--primary" onClick={() => setPaying(true)} aria-label="Qarz to'lash" title="Qarz to'lash">
                <i className="fa-solid fa-hand-holding-dollar" aria-hidden="true" />
              </button>
            )}
          </>
        ) : <div className="cu-head__main"><Skeleton height={36} radius={8} /></div>}
      </div>
      <div className="sl-bar__row">
        <PeriodSelect p={per} className="sl-period cu-period" />
        {c?.phone && <a className="cu-phone" href={`tel:${c.phone.replace(/\s/g, '')}`}><i className="fa-solid fa-phone" aria-hidden="true" /> {c.phone}</a>}
      </div>
      <PeriodExtra p={per} />
    </div>
  );

  if (ledger.error && !L) {
    return (
      <Page title="Qarz tarixi" titleHidden toolbar={toolbar}>
        <EmptyState icon="fa-triangle-exclamation" title="Yuklanmadi" text={ledger.error.message}
                    action={<Button variant="ghost" onClick={ledger.reload}>Qayta urinish</Button>} />
      </Page>
    );
  }

  // Yangisi tepada
  const rows = L ? [...L.rows].reverse() : [];

  return (
    <Page title={c ? `${c.full_name} — qarz tarixi` : 'Qarz tarixi'} titleHidden toolbar={toolbar}>
      {/* Tanlangan davrda: nasiyaga oldi · to'ladi · hozirgi qarz */}
      {L ? (
        <div className="cu-ledger-sum">
          <div className="is-plus"><span>Nasiyaga oldi</span><b>{money(L.taken, false)}</b></div>
          <div className="is-minus"><span>To'ladi</span><b>{money(L.paid + L.returned, false)}</b></div>
          <div className={`is-end${L.closing > 0 ? ' is-debt' : ''}`}>
            <span>Qarzi</span><b>{L.closing > 0 ? money(L.closing, false) : "yo'q"}</b>
          </div>
          {L.opening > 0 && <p className="cu-ledger-note">Qarzdan {money(L.opening)} — oldingi oylardan qolgan</p>}
        </div>
      ) : <Skeleton height={64} radius={12} />}

      {ledger.loading && !L ? (
        <div className="cu-ledger">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} height={58} radius={0} />)}</div>
      ) : !rows.length ? (
        <EmptyState icon="fa-book-open" title="Bu davrda yozuv yo'q"
                    text={L && L.closing > 0 ? `Qarzi ${money(L.closing)} — oldingi oylardan. Oldingi oyni tanlang.` : 'Nasiya va to\'lovlar shu yerda ko\'rinadi'} />
      ) : (
        <ol className="cu-ledger" aria-label="Qarz yozuvlari">
          {rows.map((r, i) => <LedgerItem key={i} r={r} open={openRow === i} onToggle={() => setOpenRow(openRow === i ? null : i)} />)}
        </ol>
      )}

      {isAdmin() && c && (
        <div className="cu-danger"><Button variant="danger-soft" size="sm" icon="fa-trash" onClick={remove}>Mijozni o'chirish</Button></div>
      )}

      {c && <CustomerFormModal open={editing} customer={c} onClose={() => setEditing(false)} onSaved={() => ledger.reload()} />}
      <PayDebtModal customer={paying ? c ?? null : null} onClose={() => setPaying(false)} onPaid={() => ledger.reload()} />
    </Page>
  );
}

function LedgerItem({ r, open, onToggle }: { r: LedgerRow; open: boolean; onToggle: () => void }) {
  const when = dateTime(r.date);
  if (r.type === 'debt') {
    return (
      <li className={`cu-led cu-led--debt${r.cancelled ? ' is-cancelled' : ''}`}>
        <button type="button" className="cu-led__row" onClick={onToggle} aria-expanded={open}>
          <span className="cu-led__ico" aria-hidden="true"><i className="fa-solid fa-cart-shopping" /></span>
          <span className="cu-led__main">
            <b>Nasiyaga oldi · chek #{r.receipt}{r.cancelled ? ' (bekor)' : ''}</b>
            <small>{when}{r.upfront > 0 ? ` · o'sha zahoti to'ladi ${money(r.upfront, false)}` : ''}{r.employee ? ` · ${r.employee}` : ''}</small>
          </span>
          <span className="cu-led__r"><b>+{money(r.debt, false)}</b><small>qarzi {money(r.balance, false)}</small></span>
        </button>
        {open && (
          <ul className="cu-led__items">
            {r.items.map((it, k) => <li key={k}><span>{it.name}</span><span>{qty(it.qty)} × {money(it.price, false)}</span></li>)}
            <li className="cu-led__total"><span>Chek jami</span><span>{money(r.amount, false)}</span></li>
          </ul>
        )}
      </li>
    );
  }
  if (r.type === 'payment') {
    return (
      <li className="cu-led cu-led--pay">
        <div className="cu-led__row">
          <span className="cu-led__ico" aria-hidden="true"><i className="fa-solid fa-hand-holding-dollar" /></span>
          <span className="cu-led__main">
            <b>Qarz to'ladi · {PAYMENT_LABEL[r.method] ?? r.method}</b>
            <small>{when}{r.employee ? ` · ${r.employee}` : ''}{r.note ? ` · ${r.note}` : ''}</small>
          </span>
          <span className="cu-led__r"><b>−{money(r.amount, false)}</b><small>qarzi {money(r.balance, false)}</small></span>
        </div>
      </li>
    );
  }
  return (
    <li className="cu-led cu-led--ret">
      <div className="cu-led__row">
        <span className="cu-led__ico" aria-hidden="true"><i className="fa-solid fa-rotate-left" /></span>
        <span className="cu-led__main">
          <b>{r.cancel ? 'Chek bekor qilindi' : `Tovar qaytardi · ${r.product} × ${qty(r.quantity)}`}</b>
          <small>{when}{r.receipt ? ` · chek #${r.receipt}` : ''}{r.employee ? ` · ${r.employee}` : ''}</small>
        </span>
        <span className="cu-led__r"><b>−{money(r.amount, false)}</b><small>qarzi {money(r.balance, false)}</small></span>
      </div>
    </li>
  );
}
