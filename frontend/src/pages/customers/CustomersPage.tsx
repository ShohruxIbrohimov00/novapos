import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { useAsync } from '@/lib/useAsync';
import { Button, EmptyState, Page, Select, Skeleton } from '@/components/ui';
import { CustomerFormModal } from './CustomerFormModal';
import { PayDebtModal } from './PayDebtModal';
import { hasDebt, matchCustomer, type Customer } from './types';
import '@/styles/listpage.css';
import './customers.css';

type Filter = 'debt' | 'all';
type Sort = 'debt' | 'page' | 'name' | 'recent';

const SORTS: { value: Sort; label: string; icon: string }[] = [
  { value: 'debt', label: "Qarz bo'yicha (kattasi tepada)", icon: 'fa-arrow-down-wide-short' },
  { value: 'page', label: "Bet raqami bo'yicha", icon: 'fa-book' },
  { value: 'name', label: "Ism bo'yicha (A–Z)", icon: 'fa-arrow-down-a-z' },
  { value: 'recent', label: 'Oxirgi xarid', icon: 'fa-clock' },
];

/**
 * Mijozlar va nasiya daftari. Sarlavha yo'q (nomi pastki menyuda).
 * Tepada: [Qarzdorlar | Hammasi] [tartib] [+] · qidiruv (bet raqami, ism, telefon).
 * Qator: [bet] ism / telefon · qarz · [to'lash] [tarix]. Qatorni bosish — qarz tarixi sahifasi.
 * Sukut: qarzdorlar (eng katta qarz tepada).
 */
export function CustomersPage() {
  const nav = useNavigate();
  const { data, loading, error, reload } = useAsync(() => api<Customer[]>('/api/customers/'));
  const [params, setParams] = useSearchParams();
  const filter: Filter = params.get('f') === 'all' ? 'all' : 'debt';
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('debt');
  const [formOpen, setFormOpen] = useState(false);
  const [paying, setPaying] = useState<Customer | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const active = useMemo(() => (data ?? []).filter((c) => c.is_active !== false), [data]);
  const debtors = useMemo(() => active.filter(hasDebt), [active]);
  const totalDebt = useMemo(() => debtors.reduce((s, c) => s + c.current_debt, 0), [debtors]);

  const term = q.trim();
  const exactPage = /^\d+$/.test(term) ? active.find((c) => c.page_number === Number(term)) ?? null : null;

  const shown = useMemo(() => {
    // Qidiruvda — hamma mijozlardan (qarzi yo'q mijoz ham topilsin)
    const base = term ? active : filter === 'debt' ? debtors : active;
    const list = base.filter((c) => matchCustomer(c, term));
    const by: Record<Sort, (a: Customer, b: Customer) => number> = {
      debt: (a, b) => b.current_debt - a.current_debt || (a.page_number ?? 1e9) - (b.page_number ?? 1e9),
      page: (a, b) => (a.page_number ?? 1e9) - (b.page_number ?? 1e9),
      name: (a, b) => a.full_name.localeCompare(b.full_name),
      recent: (a, b) => (b.last_purchase_date ?? '').localeCompare(a.last_purchase_date ?? ''),
    };
    const sorted = [...list].sort(by[sort]);
    return exactPage ? [exactPage, ...sorted.filter((c) => c.id !== exactPage.id)] : sorted;
  }, [active, debtors, filter, term, sort, exactPage]);

  const setFilter = (f: Filter) => setParams(f === 'debt' ? {} : { f }, { replace: true });
  const open = (c: Customer) => nav(`/customers/${c.id}`);

  // "/" — qidiruvga (kompyuterda tez ish); Enter — birinchi mijoz
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target as HTMLElement).closest('input, textarea, [contenteditable]')) { e.preventDefault(); searchRef.current?.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const toolbar = (
    <div className="sl-bar">
      <div className="sl-bar__row">
        <div className="sl-seg" role="tablist" aria-label="Filtr">
          <button type="button" role="tab" aria-selected={filter === 'debt'} onClick={() => setFilter('debt')}>
            Qarzdorlar<span className="sl-seg__n">{debtors.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={filter === 'all'} onClick={() => setFilter('all')}>
            Hammasi<span className="cu-seg__n">{active.length}</span>
          </button>
        </div>
        <Select<Sort> bare aria-label="Tartib" triggerIcon={SORTS.find((s) => s.value === sort)?.icon ?? 'fa-sort'}
                      triggerDot={sort !== 'debt'} value={sort} onChange={setSort} options={SORTS} />
        <button type="button" className="lp-icon lp-icon--primary" onClick={() => setFormOpen(true)} aria-label="Mijoz qo'shish" title="Mijoz qo'shish">
          <i className="fa-solid fa-user-plus" aria-hidden="true" />
        </button>
      </div>
      <div className="sl-search">
        <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
        <input ref={searchRef} type="search" aria-label="Mijoz qidirish" placeholder="Bet raqami, ism yoki telefon" value={q}
               onChange={(e) => setQ(e.target.value)}
               onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { e.preventDefault(); open(exactPage ?? shown[0]); } }} />
      </div>
    </div>
  );

  const body = error && !data ? (
    <EmptyState icon={error.offline ? 'fa-wifi' : 'fa-triangle-exclamation'} title={error.offline ? "Internet yo'q" : 'Mijozlar yuklanmadi'}
                text={error.message} action={<Button variant="ghost" onClick={reload}>Qayta urinish</Button>} />
  ) : loading && !data ? (
    <div className="cu-list">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} height={60} radius={0} />)}</div>
  ) : !shown.length ? (
    term ? (
      <EmptyState icon="fa-magnifying-glass" title="Hech narsa topilmadi"
                  text={/^\d+$/.test(term) ? `${term}-betda mijoz yo'q` : `"${term}" bo'yicha mijoz yo'q`}
                  action={<Button icon="fa-user-plus" onClick={() => setFormOpen(true)}>{/^\d+$/.test(term) ? `${term}-betga mijoz yozish` : "Mijoz qo'shish"}</Button>} />
    ) : filter === 'debt' && active.length ? (
      <EmptyState icon="fa-circle-check" title="Qarzdor yo'q" text="Hamma mijozlar qarzini to'lagan"
                  action={<Button variant="ghost" onClick={() => setFilter('all')}>Hamma mijozlar</Button>} />
    ) : (
      <EmptyState icon="fa-book" title="Nasiya daftari bo'sh" text="Mijoz qo'shilganda unga daftardagi bet raqami beriladi — kassada shu raqam bilan topiladi"
                  action={<Button icon="fa-user-plus" onClick={() => setFormOpen(true)}>Mijoz qo'shish</Button>} />
    )
  ) : (
    <ul className="cu-list" aria-label="Mijozlar">
      <li className="cu-thead" aria-hidden="true">
        <span className="cu-thead__cols"><span>Bet</span><span>Mijoz</span><span>Telefon</span><span>Oxirgi xarid</span><span className="is-r">Qarz</span></span>
        <span className="cu-thead__acts" />
      </li>
      {shown.map((c) => {
        const debt = hasDebt(c);
        return (
          <li key={c.id} className={`cu-row${c.id === exactPage?.id ? ' is-exact' : ''}`}>
            <Link to={`/customers/${c.id}`} className="cu-row__open" aria-label={`${c.full_name} — qarz tarixi`}>
              <span className="cu-page" aria-label={`${c.page_number ?? '—'}-bet`}>{c.page_number ?? '—'}</span>
              <span className="cu-row__main">
                <span className="cu-row__name" translate="no">{c.full_name}</span>
                <span className="cu-row__meta">
                  {c.phone || "telefon yo'q"}
                  {c.last_purchase_date && <span className="cu-row__last"> · {dateTime(c.last_purchase_date).slice(0, 5)}</span>}
                </span>
              </span>
              <span className="cu-row__col cu-row__col--phone">{c.phone || '—'}</span>
              <span className="cu-row__col">{c.last_purchase_date ? dateTime(c.last_purchase_date) : '—'}</span>
              <span className={`cu-row__debt${debt ? ' is-debt' : ''}`}>{debt ? money(c.current_debt, false) : '—'}</span>
            </Link>
            <span className="cu-row__acts">
              {debt && (
                <button type="button" className="cu-act cu-act--pay" onClick={() => setPaying(c)} aria-label={`${c.full_name} — qarz to'lash`} title="Qarz to'lash">
                  <i className="fa-solid fa-hand-holding-dollar" aria-hidden="true" />
                </button>
              )}
              <Link to={`/customers/${c.id}`} className="cu-act" aria-label={`${c.full_name} — qarz tarixi`} title="Qarz tarixi">
                <i className="fa-solid fa-clock-rotate-left" aria-hidden="true" />
              </Link>
            </span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <Page title="Mijozlar va nasiya" titleHidden toolbar={toolbar}>
      {debtors.length > 0 && (
        <div className="sl-sum">
          <div className="sl-sum__main"><b className="tone-danger">{money(totalDebt)}</b><span>{debtors.length} ta qarzdor</span></div>
        </div>
      )}
      {body}
      <CustomerFormModal open={formOpen} customer={null}
                         initialPage={/^\d+$/.test(term) && !exactPage ? Number(term) : undefined}
                         onClose={() => setFormOpen(false)} onSaved={(c) => { reload(); nav(`/customers/${c.id}`); }} />
      <PayDebtModal customer={paying} onClose={() => setPaying(null)} onPaid={() => reload()} />
    </Page>
  );
}
