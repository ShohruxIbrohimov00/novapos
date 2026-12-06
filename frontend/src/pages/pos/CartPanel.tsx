import { memo } from 'react';
import { money, qty } from '@/lib/format';
import { Button, EmptyState } from '@/components/ui';
import { isWeight, lineGross, lineTotal, UNIT_SHORT, type CartItem } from './types';

interface Props {
  items: CartItem[];
  /** Qator chegirmalaridan keyingi summa */
  subtotal: number;
  /** Chek chegirmasi, so'mda */
  cartDiscount: number;
  total: number;
  onQty: (id: number, q: number) => void;
  onWeight: (id: number) => void;
  onRemove: (id: number) => void;
  onClear: () => void;
  onCheckout: () => void;
  /** Chek chegirmasi oynasi */
  onCartDiscount: () => void;
  heldCount: number;
  onHold: () => void;
  onShowHeld: () => void;
}

/**
 * Savat. Har qator — bitta ixcham qator: [nom / narx] [− son +] [summa].
 * Pastda: Jami 113 000 [%]  [To'lov]. Telefonda sarlavha yashirin — tugmalari "Savat / Mahsulotlar" qatorida.
 */
export const CartPanel = memo(function CartPanel({
  items, subtotal, cartDiscount, total, onQty, onWeight, onRemove, onClear, onCheckout,
  onCartDiscount, heldCount, onHold, onShowHeld,
}: Props) {
  const count = items.length;
  return (
    <aside className="pos-cart" aria-label="Savat">
      <header className="pos-cart__head">
        <h2>Savat</h2>
        {count > 0 && <span className="pos-cart__count">{count} xil</span>}
        <CartTools heldCount={heldCount} onShowHeld={onShowHeld} canEdit={count > 0} onHold={onHold} onClear={onClear} />
      </header>

      <div className="pos-cart__list">
        {!count ? (
          <EmptyState icon="fa-basket-shopping" title="Savat bo'sh" text="Tovarni skanerlang yoki ro'yxatdan tanlang" />
        ) : (
          <ul>
            {items.map((i) => {
              const weight = isWeight(i.unit);
              const pending = weight && i.qty <= 0;
              const over = i.qty > i.stock;
              return (
                <li key={i.id} className={`pos-line${pending ? ' is-pending' : ''}${over && !pending ? ' is-over' : ''}`}>
                  <div className="pos-line__main">
                    <span className="pos-line__name" translate="no">{i.name}</span>
                    <span className="pos-line__meta">
                      {money(i.price, false)}{weight ? `/${UNIT_SHORT[i.unit]}` : ''}
                      {i.discount ? <em> −{money(i.discount, false)}</em> : null}
                      {over && !pending ? <strong> · omborda {qty(i.stock)}</strong> : null}
                    </span>
                  </div>

                  {weight ? (
                    <span className="pos-line__wgt">
                      <button type="button" className="pos-line__weight" onClick={() => onWeight(i.id)}>
                        {pending ? 'Vazn?' : `${qty(i.qty)} ${UNIT_SHORT[i.unit]}`}
                      </button>
                      <button type="button" className="pos-line__x" onClick={() => onRemove(i.id)} aria-label={`${i.name} — olib tashlash`}>
                        <i className="fa-solid fa-xmark" aria-hidden="true" />
                      </button>
                    </span>
                  ) : (
                    <span className="pos-qty" role="group" aria-label={`${i.name} soni`}>
                      {/* 1 donada "−" o'rnida o'chirish */}
                      <button type="button" onClick={() => (i.qty > 1 ? onQty(i.id, i.qty - 1) : onRemove(i.id))}
                              aria-label={i.qty > 1 ? 'Kamaytirish' : `${i.name} — olib tashlash`} className={i.qty > 1 ? undefined : 'is-del'}>
                        <i className={`fa-solid ${i.qty > 1 ? 'fa-minus' : 'fa-trash-can'}`} aria-hidden="true" />
                      </button>
                      <input inputMode="numeric" value={i.qty} aria-label="Soni"
                             onChange={(e) => { const v = parseInt(e.target.value, 10); if (v >= 1) onQty(i.id, v); }}
                             onFocus={(e) => e.target.select()} />
                      <button type="button" onClick={() => onQty(i.id, i.qty + 1)} aria-label="Ko'paytirish"><i className="fa-solid fa-plus" aria-hidden="true" /></button>
                    </span>
                  )}

                  <span className="pos-line__sum">
                    {i.discount ? <s>{money(lineGross(i), false)}</s> : null}
                    {money(lineTotal(i), false)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <footer className="pos-cart__foot">
        <div className="pos-pay__total">
          <span className="pos-pay__label">Jami{cartDiscount > 0 && <> · <s>{money(subtotal, false)}</s></>}</span>
          <span className="pos-pay__row">
            <b>{money(total, false)}</b>
            <button type="button" className={`pos-pay__disc${cartDiscount > 0 ? ' is-on' : ''}`} onClick={onCartDiscount} disabled={!count}
                    aria-label={cartDiscount > 0 ? `Chekka chegirma ${money(cartDiscount, false)} so'm — o'zgartirish` : 'Chekka chegirma'}
                    title="Chekka chegirma">
              <i className="fa-solid fa-percent" aria-hidden="true" />
            </button>
          </span>
        </div>
        <Button variant="primary" size="lg" className="pos-pay__btn" disabled={!count} onClick={onCheckout}>
          To'lov <kbd className="pos-kbd">F4</kbd>
        </Button>
      </footer>
    </aside>
  );
});

/** Kechiktirish, kechiktirilganlar va tozalash — kompyuterda savat sarlavhasida, telefonda "Savat / Mahsulotlar" qatorida */
export function CartTools({ heldCount, onShowHeld, canEdit, onHold, onClear }: {
  heldCount: number; onShowHeld: () => void; canEdit: boolean; onHold: () => void; onClear: () => void;
}) {
  return (
    <span className="pos-ctools">
      {heldCount > 0 && (
        <button type="button" className="pos-ctools__held" onClick={onShowHeld} title="Kechiktirilgan cheklar">
          <i className="fa-solid fa-clock-rotate-left" aria-hidden="true" />{heldCount}
          <span className="sr-only"> ta kechiktirilgan chek</span>
        </button>
      )}
      {canEdit && (
        <button type="button" className="pos-ctools__btn" onClick={onHold} aria-label="Chekni kechiktirish" title="Chekni kechiktirish (mijoz kutib turadi)">
          <i className="fa-solid fa-pause" aria-hidden="true" />
        </button>
      )}
      {canEdit && (
        <button type="button" className="pos-ctools__btn pos-ctools__btn--del" onClick={onClear} aria-label="Savatni tozalash" title="Savatni tozalash">
          <i className="fa-solid fa-trash-can" aria-hidden="true" />
        </button>
      )}
    </span>
  );
}
