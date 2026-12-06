import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { dateTime, money, qty as fmtQty } from '@/lib/format';
import { useAsync } from '@/lib/useAsync';
import { useBreakpoint } from '@/lib/useBreakpoint';
import { useLive } from '@/lib/live';
import { Badge, Button, EmptyState, Modal, Page, Select, Skeleton } from '@/components/ui';
import { SaleDetail } from './SaleDetail';
import { METHOD, receiptNo, type Method, type Sale, type SaleReturn, type Summary } from './types';
import '../products/products.css';
import '@/styles/listpage.css';
import './sales.css';
import { PeriodExtra, PeriodSelect, usePeriod } from '@/components/PeriodSelect';

type View = 'sales' | 'returns';
type MethodFilter = Method | 'all' | 'cancelled';
const STEP = 100;
const pad = (n: number) => String(n).padStart(2, '0');
const hm = (iso: string) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

const METHOD_FILTERS: { value: MethodFilter; label: string; icon: string }[] = [
  { value: 'all', label: "Hamma to'lovlar", icon: 'fa-list' },
  { value: 'naqd', label: 'Naqd', icon: 'fa-money-bill-wave' },
  { value: 'plastik', label: 'Karta', icon: 'fa-credit-card' },
  { value: 'aralash', label: 'Naqd + karta', icon: 'fa-money-bill-transfer' },
  { value: 'nasiya', label: 'Nasiya', icon: 'fa-book' },
  { value: 'cancelled', label: 'Bekor qilingan', icon: 'fa-ban' },
];

/** Chek raqamiga o'xshaydimi: "#125" / "№125" (tartib raqami) yoki eski "CH-AB12" */
const looksLikeReceipt = (s: string) => /^[#№]\d{1,9}$/.test(s)
  || (/^(ch-)?[a-z0-9]{4,8}$/i.test(s) && /\d/.test(s) && /[a-z]/i.test(s.replace(/^ch-/i, '')));

/**
 * Sotuv tarixi. Sahifa nomi pastki menyuda bor — sarlavha ekranda yo'q (joy ro'yxat uchun).
 * Telefon: [Cheklar | Qaytarishlar] [Davr ▾] · [qidiruv] [filtr] · qisqa jami · ro'yxat (chek — pastdan oynada).
 * Kompyuter: xuddi shu yuqori qism, chapda ro'yxat, o'ngda tanlangan chek.
 */
export function SalesPage() {
  const wide = useBreakpoint() === 'desktop';
  const [params, setParams] = useSearchParams();
  const view = (params.get('v') as View) || 'sales';
  const per = usePeriod();
  const { start, end } = per;
  const [method, setMethod] = useState<MethodFilter>('all');
  const [q, setQ] = useState('');
  const [debQ, setDebQ] = useState('');
  const [limit, setLimit] = useState(STEP);
  const [openId, setOpenId] = useState<number | null>(null);

  useEffect(() => { const t = setTimeout(() => setDebQ(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setLimit(STEP); }, [start, end, method, view]);

  const receiptQ = looksLikeReceipt(debQ) ? debQ : '';
  const salesUrl = receiptQ
    ? `/api/sales/history?receipt=${encodeURIComponent(receiptQ)}`
    : `/api/sales/history?start_date=${start}&end_date=${end}&limit=${limit}`
      + (method === 'cancelled' ? '&include_cancelled=true' : method !== 'all' ? `&payment_method=${method}` : '');

  const sales = useAsync(() => (view === 'sales' ? api<Sale[]>(salesUrl) : Promise.resolve([] as Sale[])), [salesUrl, view]);
  const summary = useAsync(() => api<Summary>(`/api/sales/summary?start_date=${start}&end_date=${end}`), [start, end]);
  const rets = useAsync(() => (view === 'returns' ? api<SaleReturn[]>(`/api/sales/returns?start_date=${start}&end_date=${end}&limit=500`) : Promise.resolve([] as SaleReturn[])), [start, end, view]);

  // Ochilgan chek — har doim serverdan yangisi (qaytarish/bekor qilishdan keyin ham)
  const detail = useAsync(() => (openId ? api<Sale>(`/api/sales/${openId}`) : Promise.resolve(null)), [openId]);

  // Real vaqt: boshqa kassada sotuv, qaytarish yoki bekor qilish — ro'yxat va jami yangilanadi
  const liveTimer = useRef<ReturnType<typeof setTimeout>>();
  useLive(['sale_created', 'sale_changed', 'connected'], (ev, data) => {
    clearTimeout(liveTimer.current);
    liveTimer.current = setTimeout(() => {
      summary.reload();
      if (view === 'sales') sales.reload(); else rets.reload();
      if (ev === 'sale_changed' && Number(data.sale_id) === openId) detail.reload();
    }, 600);
  });

  const list = useMemo(() => {
    let l = sales.data ?? [];
    if (method === 'cancelled' && !receiptQ) l = l.filter((s) => s.is_cancelled);
    const term = receiptQ ? '' : debQ.toLowerCase();
    if (term) {
      l = l.filter((s) => (s.customer_name ?? '').toLowerCase().includes(term)
        || (s.employee_name ?? '').toLowerCase().includes(term)
        || s.receipt_number.toLowerCase().includes(term) || (s.receipt_label ?? '') === term.replace(/^[#№]/, '')
        || s.items.some((i) => i.product_name.toLowerCase().includes(term)));
    }
    return l;
  }, [sales.data, method, debQ, receiptQ]);

  const retList = useMemo(() => {
    const term = debQ.toLowerCase();
    return (rets.data ?? []).filter((r) => !term || r.product_name.toLowerCase().includes(term) || (r.receipt_number ?? '').toLowerCase().includes(term) || (r.reason ?? '').toLowerCase().includes(term));
  }, [rets.data, debQ]);

  const changed = () => { sales.reload(); summary.reload(); detail.reload(); if (view === 'returns') rets.reload(); };
  const opened = detail.data && detail.data.id === openId ? detail.data : (sales.data ?? []).find((s) => s.id === openId) ?? null;
  const S = summary.data;
  const setView = (v: View) => { setOpenId(null); setParams(v === 'sales' ? {} : { v }, { replace: true }); };
  const multiDay = per.multiDay;
  // Filtr faol bo'lsa — jami ro'yxatdagi cheklardan (aks holda "Nasiya" tanlanganda hamma savdo ko'rinib chalg'itardi)
  const filtered = method !== 'all' && !receiptQ;
  const shownTotal = filtered
    ? list.filter((x) => !x.is_cancelled || method === 'cancelled')
        .reduce((a, x) => a + (x.refunded_amount > 0 && !x.is_cancelled ? x.net_amount : x.total_amount), 0)
    : S?.total ?? 0;
  const shownCount = filtered ? list.length : S?.count ?? 0;

  const toolbar = (
    <div className="sl-bar">
      <div className="sl-bar__row">
        <div className="sl-seg" role="tablist" aria-label="Ko'rinish">
          <button type="button" role="tab" aria-selected={view === 'sales'} onClick={() => setView('sales')}>Cheklar</button>
          <button type="button" role="tab" aria-selected={view === 'returns'} onClick={() => setView('returns')}>
            Qaytarish{S && S.returns_count > 0 && <span className="sl-seg__n">{S.returns_count}</span>}
          </button>
        </div>
        <PeriodSelect p={per} onChange={() => setOpenId(null)} />
      </div>
      <PeriodExtra p={per} onChange={() => setOpenId(null)} />

      <div className="sl-bar__row">
        <div className="sl-search">
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
          <input type="search" aria-label="Qidirish" value={q} onChange={(e) => setQ(e.target.value)}
                 placeholder={view === 'sales' ? 'Chek (#125), mijoz, tovar' : 'Tovar, chek, sabab'} />
        </div>
        {view === 'sales' && !receiptQ && (
          <Select<MethodFilter> bare aria-label="To'lov turi bo'yicha filtr" triggerIcon="fa-filter" triggerDot={method !== 'all'}
                                value={method} options={METHOD_FILTERS} onChange={(m) => { setMethod(m); setOpenId(null); }} />
        )}
      </div>
    </div>
  );

  // Qisqa jami: bitta qatorda summa, ostida to'lov turlari bo'yicha
  const totals = view === 'sales' && (
    <div className="sl-sum" aria-live="polite">
      <div className="sl-sum__main">
        <b>{S || filtered ? money(shownTotal) : '…'}</b>
        <span>{S || filtered ? `${shownCount} ta chek` : ''}</span>
        {method !== 'all' && (
          <button type="button" className="sl-sum__filter" onClick={() => setMethod('all')} aria-label="Filtrni olib tashlash">
            {METHOD_FILTERS.find((f) => f.value === method)?.label} <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        )}
      </div>
      {S && !filtered && (
        <div className="sl-sum__by">
          <span><i className="fa-solid fa-money-bill-wave tone-success" aria-hidden="true" /> {money(S.by_method.naqd ?? 0, false)}</span>
          <span><i className="fa-solid fa-credit-card tone-primary" aria-hidden="true" /> {money(S.by_method.plastik ?? 0, false)}</span>
          <span><i className="fa-solid fa-book tone-warning" aria-hidden="true" /> {money(S.by_method.nasiya ?? 0, false)}</span>
          {S.returns_amount > 0 && <span className="tone-danger"><i className="fa-solid fa-rotate-left" aria-hidden="true" /> −{money(S.returns_amount, false)}</span>}
        </div>
      )}
    </div>
  );

  const listBody = view === 'returns' ? (
    rets.loading && !rets.data ? <div className="sl-list">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} height={58} radius={12} />)}</div>
      : !retList.length ? <EmptyState icon="fa-rotate-left" title="Qaytarish yo'q" text="Bu davrda tovar qaytarilmagan" />
      : (
        <ul className="sl-list">
          {retList.map((r) => (
            <li key={r.id}>
              <button type="button" className="sl-row" onClick={() => r.sale_id && setOpenId(r.sale_id)} aria-current={openId === r.sale_id || undefined}>
                <div className="sl-row__time">{hm(r.created_at)}{multiDay && <small>{dateTime(r.created_at).slice(0, 5)}</small>}</div>
                <div className="sl-row__main">
                  <div className="sl-row__top"><b>{r.product_name}</b> <span className="sl-row__qty">× {fmtQty(r.quantity)}</span>{r.is_cancel && <span className="sl-tag">Bekor</span>}</div>
                  <div className="sl-row__meta">#{receiptNo(r)} · {r.employee_name}{r.reason && ` · ${r.reason}`}</div>
                </div>
                <div className="sl-row__sum tone-danger">−{money(r.refund_amount, false)}</div>
              </button>
            </li>
          ))}
        </ul>
      )
  ) : sales.error && !sales.data ? (
    <EmptyState icon={sales.error.offline ? 'fa-wifi' : 'fa-triangle-exclamation'} title={sales.error.offline ? "Internet yo'q" : 'Yuklanmadi'}
                text={sales.error.message} action={<Button variant="ghost" onClick={sales.reload}>Qayta urinish</Button>} />
  ) : sales.loading && !sales.data ? (
    <div className="sl-list">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} height={58} radius={12} />)}</div>
  ) : !list.length ? (
    <EmptyState icon="fa-receipt" title={receiptQ ? 'Chek topilmadi' : debQ ? 'Hech narsa topilmadi' : "Bu davrda sotuv yo'q"}
                text={receiptQ ? `"${receiptQ}" raqamli chek yo'q` : undefined} />
  ) : (
    <>
      <ul className="sl-list">
        {list.map((s) => {
          const m = METHOD[s.payment_method] ?? METHOD.naqd;
          const names = s.items.map((i) => i.product_name);
          return (
            <li key={s.id}>
              <button type="button" className={`sl-row${s.is_cancelled ? ' is-cancelled' : ''}`} onClick={() => setOpenId(s.id)}
                      aria-current={openId === s.id || undefined}>
                <div className="sl-row__time">
                  {hm(s.created_at)}
                  {(multiDay || receiptQ) && <small>{dateTime(s.created_at).slice(0, receiptQ ? 10 : 5)}</small>}
                </div>
                <div className="sl-row__main">
                  <div className="sl-row__top">
                    <span className="sl-row__no">#{receiptNo(s)}</span>
                    <i className={`fa-solid ${m.icon} sl-m sl-m--${s.payment_method}`} aria-label={m.label} />
                    {s.customer_name && <span className="sl-row__cust">{s.customer_name}</span>}
                    {s.is_cancelled ? <Badge tone="red">Bekor</Badge> : s.returns_count > 0 ? <Badge tone="amber">Qaytarish</Badge> : null}
                  </div>
                  <div className="sl-row__meta">
                    {names.length ? `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3}` : ''}` : s.is_cancelled ? '—' : 'Hammasi qaytarilgan'}
                  </div>
                </div>
                <div className="sl-row__sum" title={s.refunded_amount > 0 ? `Chek: ${money(s.total_amount)}, qaytarilgan: ${money(s.refunded_amount)}` : undefined}>
                  {money(s.refunded_amount > 0 && !s.is_cancelled ? s.net_amount : s.total_amount, false)}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
      {!receiptQ && (sales.data?.length ?? 0) >= limit && limit < 500 && (
        <div className="inv-more"><Button variant="ghost" loading={sales.loading} onClick={() => setLimit((l) => Math.min(500, l + STEP))}>Yana yuklash</Button></div>
      )}
    </>
  );

  return (
    <Page title="Sotuv tarixi" titleHidden toolbar={toolbar}>
      <div className="sl-layout">
        <section aria-label={view === 'sales' ? 'Cheklar' : 'Qaytarishlar'}>
          {totals}
          {listBody}
        </section>
        {wide && (
          <aside className="sl-pane" aria-label="Chek tafsiloti">
            {opened ? <SaleDetail sale={opened} onChanged={changed} />
              : <EmptyState icon="fa-hand-pointer" title="Chekni tanlang" text="Tafsilot, qaytarish va qayta chop etish shu yerda" />}
          </aside>
        )}
      </div>

      {!wide && (
        <Modal open={!!opened} onClose={() => setOpenId(null)} title={opened ? `Chek #${receiptNo(opened)}` : ''} wide>
          {opened && <SaleDetail sale={opened} onChanged={changed} />}
        </Modal>
      )}
    </Page>
  );
}
