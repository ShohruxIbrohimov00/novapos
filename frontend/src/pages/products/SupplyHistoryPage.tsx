import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { isAdmin } from '@/lib/auth';
import { SupplyDocsList } from './SupplyDocsList';
import { api } from '@/lib/api';
import { localDate, money, qty as fmtQty } from '@/lib/format';
import { useAsync } from '@/lib/useAsync';
import { Badge, Button, EmptyState, Page, Skeleton } from '@/components/ui';
import { PeriodExtra, PeriodSelect, usePeriod } from '@/components/PeriodSelect';
import '@/styles/listpage.css';
import { SUPPLY_TYPE, type SupplyRow } from './data';
import './products.css';

const pad = (n: number) => String(n).padStart(2, '0');

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = localDate(), key = localDate(d);
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (key === today) return 'Bugun';
  if (key === localDate(y)) return 'Kecha';
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
};
const time = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

export function SupplyHistoryPage() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const view: 'docs' | 'items' = params.get('t') === 'items' ? 'items' : 'docs';
  const per = usePeriod();
  const { start, end } = per;
  const [q, setQ] = useState('');
  const setView = (v: 'docs' | 'items') => setParams(v === 'docs' ? {} : { t: v }, { replace: true });

  const { data, loading, error, reload } = useAsync(
    () => api<SupplyRow[]>(`/api/products/supply-history?limit=1000&start_date=${start}&end_date=${end}`),
    [start, end],
  );

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? []).filter((r) => !term || r.product_name.toLowerCase().includes(term) || (r.supplier_name ?? '').toLowerCase().includes(term));
  }, [data, q]);

  const total = rows.reduce((s, r) => s + r.total_cost, 0);
  const unpaid = rows.filter((r) => !r.is_paid).reduce((s, r) => s + r.total_cost, 0);

  const groups = useMemo(() => {
    const m = new Map<string, { label: string; items: SupplyRow[]; sum: number }>();
    rows.forEach((r) => {
      const k = r.created_at ? localDate(new Date(r.created_at)) : '—';
      const g = m.get(k) ?? { label: r.created_at ? dayLabel(r.created_at) : '—', items: [], sum: 0 };
      g.items.push(r); g.sum += r.total_cost; m.set(k, g);
    });
    return [...m.values()];
  }, [rows]);

  const top = useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach((r) => m.set(r.product_name, (m.get(r.product_name) ?? 0) + r.total_cost));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [rows]);

  return (
    <Page title="Kirimlar" titleHidden
          toolbar={
            <div className="sl-bar">
              <div className="sl-bar__row">
                <button type="button" className="lp-back" onClick={() => nav('/products')} aria-label="Omborga qaytish" title="Omborga qaytish">
                  <i className="fa-solid fa-arrow-left" aria-hidden="true" />
                </button>
                <div className="sl-seg" role="tablist" aria-label="Ko'rinish">
                  <button type="button" role="tab" aria-selected={view === 'docs'} onClick={() => setView('docs')}>Hujjatlar</button>
                  <button type="button" role="tab" aria-selected={view === 'items'} onClick={() => setView('items')}>Tovarlar</button>
                </div>
                <PeriodSelect p={per} />
              </div>
              <PeriodExtra p={per} />
              <div className="sl-bar__row">
                <div className="sl-search">
                  <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
                  <input type="search" aria-label="Qidirish" placeholder="Tovar yoki ta'minotchi" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                {isAdmin() && (
                  <Link to="/products/supply/new?return=1" className="lp-icon" aria-label="Ta'minotchiga qaytarish" title="Ta'minotchiga qaytarish">
                    <i className="fa-solid fa-rotate-left" aria-hidden="true" />
                  </Link>
                )}
                <Link to="/products/supply/new" className="lp-icon lp-icon--primary" aria-label="Yangi kirim (nakladnoy)" title="Yangi kirim (nakladnoy)">
                  <i className="fa-solid fa-plus" aria-hidden="true" />
                </Link>
              </div>
            </div>
          }>
      {view === 'docs' ? <SupplyDocsList start={start} end={end} q={q} /> : <>
      <div className="sl-sum">
        <div className="sl-sum__main"><b>{money(total)}</b><span>{rows.length} ta kirim</span></div>
        {unpaid > 0 && <div className="sl-sum__by"><span className="tone-danger"><i className="fa-solid fa-hand-holding-dollar" aria-hidden="true" /> qarzga {money(unpaid, false)}</span></div>}
      </div>

      <div className="sh-layout">
        <section aria-label="Kirimlar">
          {error && !data ? (
            <EmptyState icon={error.offline ? 'fa-wifi' : 'fa-triangle-exclamation'} title={error.offline ? "Internet yo'q" : 'Yuklanmadi'}
                        text={error.message} action={<Button variant="ghost" onClick={reload}>Qayta urinish</Button>} />
          ) : loading && !data ? (
            <div className="sh-list">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} height={68} radius={14} />)}</div>
          ) : !rows.length ? (
            <EmptyState icon="fa-truck-ramp-box" title="Bu davrda kirim yo'q" text={q ? `"${q}" bo'yicha topilmadi` : 'Tovar qabul qilinganda shu yerda ko\'rinadi'} />
          ) : (
            groups.map((g) => (
              <div key={g.label} className="sh-group">
                <div className="sh-group__head"><h2>{g.label}</h2><span>{money(g.sum)}</span></div>
                <ul className="sh-list">
                  {g.items.map((r) => {
                    const t = SUPPLY_TYPE[r.supply_type ?? ''] ?? SUPPLY_TYPE.restock;
                    return (
                      <li key={r.id}>
                        <Link to={`/products/${r.product_id}`} className="sh-row">
                          <div className="sh-row__main">
                            <div className="sh-row__name" translate="no">{r.product_name}</div>
                            <div className="sh-row__meta">
                              <span>{fmtQty(r.quantity_received)} {r.unit_type} × {money(r.supply_price, false)}</span>
                              <span><i className="fa-regular fa-clock" aria-hidden="true" /> {time(r.created_at)}</span>
                              {r.supplier_name && <span><i className="fa-solid fa-truck" aria-hidden="true" /> {r.supplier_name}</span>}
                              {r.employee_name && <span><i className="fa-solid fa-user" aria-hidden="true" /> {r.employee_name}</span>}
                            </div>
                          </div>
                          <div className="sh-row__r">
                            <b>{money(r.total_cost)}</b>
                            <span className="sh-row__badges">
                              <Badge tone={t.tone}>{t.label}</Badge>
                              {!r.is_paid && <Badge tone="red">Qarzga</Badge>}
                            </span>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </section>

        {top.length > 0 && (
          <aside className="sh-side pf-card" aria-label="Eng ko'p kirim">
            <div className="pf-card__head"><span>Eng ko'p kirim qilingan</span></div>
            <ul className="sh-top">
              {top.map(([name, sum]) => (
                <li key={name}>
                  <div className="sh-top__row"><span>{name}</span><b>{money(sum, false)}</b></div>
                  <div className="sh-top__bar"><i style={{ width: `${Math.max(4, (sum / top[0][1]) * 100)}%` }} /></div>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
      </>}
    </Page>
  );
}
