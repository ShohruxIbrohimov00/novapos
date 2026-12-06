import { memo, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { money, qty } from '@/lib/format';
import { EmptyState, Skeleton } from '@/components/ui';
import { isWeight, UNIT_SHORT, type Product } from './types';

/** Shtrix-kodsiz tovarlar (non, ko'katlar...) — tez bosish uchun yuqorida chip ko'rinishida */
export const QuickChips = memo(function QuickChips({ products, onPick, inCart }: { products: Product[]; onPick: (p: Product) => void; inCart: Record<number, number> }) {
  const quick = useMemo(() => products.filter((p) => !p.barcode && !p.short_code), [products]);
  if (!quick.length) return null;
  return (
    <div className="pos-chips" role="group" aria-label="Tezkor tovarlar">
      {quick.map((p) => (
        <button key={p.id} type="button" className={`pos-chip${p.quantity <= 0 ? ' is-out' : ''}${inCart[p.id] ? ' is-in' : ''}`}
                disabled={p.quantity <= 0} onClick={() => onPick(p)}
                aria-label={`${p.name}${inCart[p.id] ? `, savatda ${qty(inCart[p.id])}` : ''}`}>
          {inCart[p.id] ? <span className="pos-incart" key={inCart[p.id]}>{qty(inCart[p.id])}</span> : null}
          <span>{p.name}</span><small>{qty(p.quantity)}</small>
        </button>
      ))}
    </div>
  );
});

const ALL = '__all__';

/** Kategoriya bo'yicha mahsulot kartalari. Tepada kategoriya tablari: "Hammasi" yoki bitta kategoriya. */
export const ProductGrid = memo(function ProductGrid({ products, loading, onPick, canAdd, inCart }: {
  products: Product[]; loading: boolean; onPick: (p: Product) => void; canAdd: boolean; inCart: Record<number, number>;
}) {
  const [cat, setCat] = useState(ALL);
  const groups = useMemo(() => {
    const m = new Map<string, Product[]>();
    for (const p of products) {
      const k = p.category_name || 'Kategoriyasiz';
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(p);
    }
    return [...m.entries()].sort((a, b) => (a[0] === 'Kategoriyasiz' ? 1 : b[0] === 'Kategoriyasiz' ? -1 : a[0].localeCompare(b[0])));
  }, [products]);

  if (loading) return <div className="pos-grid">{Array.from({ length: 12 }, (_, i) => <Skeleton key={i} height={84} radius={14} />)}</div>;
  if (!products.length) {
    // Kassir omborga kirmaydi — unga faqat tushuntirish
    return canAdd
      ? <EmptyState icon="fa-box-open" title="Mahsulot yo'q" text="Avval Ombor bo'limida mahsulot qo'shing"
                    action={<Link className="ui-btn ui-btn--primary" to="/products/new">Mahsulot qo'shish</Link>} />
      : <EmptyState icon="fa-box-open" title="Mahsulot yo'q" text="Do'kon egasi omborga tovar qo'shgach, shu yerda ko'rinadi" />;
  }
  const active = groups.some(([g]) => g === cat) ? cat : ALL;
  const shown = active === ALL ? groups : groups.filter(([g]) => g === active);
  return (
    <>
      {groups.length > 1 && (
        <div className="pos-cats" role="tablist" aria-label="Kategoriya">
          <button type="button" role="tab" aria-selected={active === ALL} onClick={() => setCat(ALL)}>
            Hammasi <small>{products.length}</small>
          </button>
          {groups.map(([g, list]) => (
            <button key={g} type="button" role="tab" aria-selected={active === g} onClick={() => setCat(g)}>
              {g} <small>{list.length}</small>
            </button>
          ))}
        </div>
      )}
      {shown.map(([cat, list]) => (
        <section key={cat} className="pos-group" aria-label={cat}>
          <h2 className="pos-group__title">{cat}</h2>
          <div className="pos-grid">
            {list.map((p) => {
              const low = p.quantity > 0 && p.quantity <= (p.min_stock_limit ?? 5);
              return (
                <button key={p.id} type="button" disabled={p.quantity <= 0} onClick={() => onPick(p)}
                        aria-label={`${p.name}, ${money(p.price_out, false)} so'm${inCart[p.id] ? `, savatda ${qty(inCart[p.id])}` : ''}`}
                        className={`pos-card${p.quantity <= 0 ? ' is-out' : low ? ' is-low' : ''}${inCart[p.id] ? ' is-in' : ''}`}>
                  {/* Savatdagi soni — key o'zgarganda "sakraydi" */}
                  {inCart[p.id] ? <span className="pos-incart" key={inCart[p.id]}>{qty(inCart[p.id])}</span> : null}
                  <span className="pos-card__name" translate="no">{p.name}</span>
                  <span className="pos-card__foot">
                    <span className="pos-card__price">{money(p.price_out, false)}{isWeight(p.unit_type) && <small>/{UNIT_SHORT[p.unit_type]}</small>}</span>
                    <span className="pos-card__qty">{p.quantity <= 0 ? 'tugagan' : qty(p.quantity)}</span>
                  </span>
                  {p.short_code && <span className="pos-card__plu">{p.short_code}</span>}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
});
