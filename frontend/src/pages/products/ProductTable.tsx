import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { money, qty } from '@/lib/format';
import { categoryOf, isLow, UNIT_SHORT, type Product } from '@/lib/products';

type Col = 'name' | 'category' | 'quantity' | 'price_in' | 'price_out' | 'margin' | 'value';
type Dir = 'asc' | 'desc';

const margin = (p: Product) => (p.price_in > 0 ? ((p.price_out - p.price_in) / p.price_in) * 100 : null);
const value = (p: Product) => Math.max(0, p.quantity) * p.price_in;

/**
 * Kompyuter: ombor jadvali. Ustun sarlavhasini bosib saralanadi, qatorni bosib — tovar sahifasi.
 * Kelish narxi, ustama va qiymat — faqat admin uchun.
 */
export function ProductTable({ products, admin }: { products: Product[]; admin: boolean }) {
  const nav = useNavigate();
  const [sort, setSort] = useState<{ col: Col; dir: Dir } | null>(null);

  const rows = useMemo(() => {
    if (!sort) return products;
    const k: Record<Col, (p: Product) => number | string> = {
      name: (p) => p.name.toLocaleLowerCase('uz'), category: (p) => categoryOf(p).toLocaleLowerCase('uz'),
      quantity: (p) => p.quantity, price_in: (p) => p.price_in, price_out: (p) => p.price_out,
      margin: (p) => margin(p) ?? -1e9, value,
    };
    const f = k[sort.col], d = sort.dir === 'asc' ? 1 : -1;
    return [...products].sort((a, b) => { const x = f(a), y = f(b); return (x < y ? -1 : x > y ? 1 : 0) * d; });
  }, [products, sort]);

  // 1-bosish: standart tartib (raqam — kattadan, matn — A-Z), 2-bosish: teskari, 3-bosish: saralashsiz
  const cycle = (col: Col, first: Dir) => setSort((s) => (
    s?.col !== col ? { col, dir: first } : s.dir === first ? { col, dir: first === 'asc' ? 'desc' : 'asc' } : null));

  const th = (col: Col, label: string, num = false) => {
    const on = sort?.col === col;
    return (
      <th className={num ? 'is-num' : undefined} aria-sort={on ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        <button type="button" onClick={() => cycle(col, num ? 'desc' : 'asc')}>
          {label}<i className={`fa-solid ${on ? (sort!.dir === 'asc' ? 'fa-arrow-up' : 'fa-arrow-down') : 'fa-sort'}`} aria-hidden="true" />
        </button>
      </th>
    );
  };

  return (
    <div className="inv-tablewrap">
      <table className="inv-table">
        <thead>
          <tr>
            {th('name', 'Tovar')}
            {th('category', 'Kategoriya')}
            <th>Kod</th>
            {th('quantity', 'Qoldiq', true)}
            {admin && th('price_in', 'Kelish', true)}
            {th('price_out', 'Sotuv', true)}
            {admin && th('margin', 'Ustama', true)}
            {admin && th('value', 'Qiymat', true)}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const low = isLow(p);
            const m = margin(p);
            return (
              <tr key={p.id} tabIndex={0} className={low ? 'is-low' : undefined}
                  onClick={() => nav(`/products/${p.id}`)}
                  onKeyDown={(e) => { if (e.key === 'Enter') nav(`/products/${p.id}`); }}>
                <td className="inv-table__name" translate="no"><b>{p.name}</b></td>
                <td className="is-muted">{categoryOf(p)}</td>
                <td><div className="inv-table__code">
                  {p.barcode && <span>{p.barcode}</span>}
                  {p.short_code && <span className="inv-tag inv-tag--plu">PLU {p.short_code}</span>}
                  {!p.barcode && !p.short_code && <span className="inv-tag inv-tag--warn">Kodsiz</span>}
                </div></td>
                <td className="is-num">
                  <b className={low ? 'tone-warn' : undefined}>{qty(p.quantity)}</b> <small>{UNIT_SHORT[p.unit_type] ?? p.unit_type}</small>
                  {low && <div className="inv-table__low">{p.quantity <= 0 ? 'tugagan' : 'kam qoldi'}</div>}
                </td>
                {admin && <td className="is-num is-muted">{money(p.price_in, false)}</td>}
                <td className="is-num"><b>{money(p.price_out, false)}</b></td>
                {admin && <td className={`is-num${m !== null && m < 0 ? ' tone-danger' : ' is-muted'}`}>{m === null ? '—' : `${Math.round(m)}%`}</td>}
                {admin && <td className="is-num is-muted">{money(value(p), false)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
